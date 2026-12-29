import { translate, type Locale } from "../core/locale.ts";
import { panelName, picksGenerateRatio } from "../lib/imagegen-names.ts";
import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { IMAGE_RATIOS } from "../core/prompt/ratio.ts";
import { failedTestBlocks, IMAGE_ENGINES, IMAGEGEN_STATES } from "../core/runner/imagegen-availability.ts";
import type { Generation, ImagegenStatus, Job } from "./contract.ts";
import { IMAGEGEN_TEST_PROMPT, type GenerationSnapshot } from "./imagegen.server.ts";
import { mcpGenerationSchema } from "./mcp-operations.ts";
import { confirmationLabel, isConfirmationBusy, type McpConfirmation } from "./mcp-services.ts";
import type { Service } from "./service.server.ts";
import type { Store } from "./store.server.ts";

export const IMAGEGEN_MCP_PATHS = {
  status: "/imagegen/status",
  get: "/imagegen/get",
  cancel: "/imagegen/cancel",
  generate: "/imagegen/generate",
  test: "/imagegen/test",
} as const;

const DEFAULT_STATUS_TIMEOUT_MS = 15_000;
const DEFAULT_CONFIRM_TIMEOUT_MS = 120_000;
const DEFAULT_TEST_TIMEOUT_MS = 120_000;
const DEFAULT_MCP_CALL_TIMEOUT_MS = 180_000;

const supportedMenus = ["character", "composer", "reverse"] as const;

export type ImagegenConfirmOptions = McpConfirmation;

export interface ImagegenMcpServices {
  signal?: AbortSignal;
  confirm?: (options: ImagegenConfirmOptions, signal?: AbortSignal) => Promise<boolean>;
  confirmTimeoutMs?: number;
  statusTimeoutMs?: number;
  testTimeoutMs?: number;
  callTimeoutMs?: number;
}

export type ImagegenMcpCall = (path: string, data: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;

export interface RegisterImagegenToolsOptions {
  callTimeoutMs?: number;
}

export type ImagegenMcpStudio = Pick<Service, "imagegen" | "db">;

const nonEmptyString = (message: string) => z.string().trim().min(1, message);

// ---------- Input schemas ----------

const engineInput = z.enum(IMAGE_ENGINES).optional();

export const imagegenStatusInputSchema = z.strictObject({
  refresh: z
    .boolean()
    .optional()
    .describe("Paksa periksa ulang mesin generate."),
  engine: engineInput.describe("Mesin yang diperiksa; kosong berarti mesin bawaan di Pengaturan."),
});

export const generationIdInputSchema = z.strictObject({
  generationId: nonEmptyString("ID hasil generate wajib diisi.").describe("ID hasil generate yang dituju."),
});

export const generateImageInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe(
    "ID job Karakter, Composer, atau Reverse yang sudah berstatus done.",
  ),
  panelIndex: z
    .number()
    .int("panelIndex harus berupa bilangan bulat.")
    .min(0, "panelIndex minimal 0.")
    .describe("Indeks panel prompt berbasis 0 seperti di hasil job (mis. 0 untuk Base/Varian 01, 3 untuk Prompt Reverse)."),
  ratio: z
    .enum(IMAGE_RATIOS)
    .optional()
    .default("auto")
    .describe(`Rasio gambar hasil, khusus Reverse (${IMAGE_RATIOS.join(", ")}). Karakter dan Composer harus auto: rasionya mengikuti prompt, ubah lewat ratios di update_job_analysis.`),
  engine: engineInput.describe("Mesin untuk gambar ini. Isi hanya bila pengguna memintanya; kosong berarti mesin bawaan di Pengaturan."),
  requestId: nonEmptyString("requestId tidak boleh kosong.")
    .optional()
    .describe("ID permintaan opsional untuk idempotensi saat pengulangan panggilan."),
});

export const testImagegenInputSchema = z.strictObject({});

// ---------- Output schemas ----------

export const mcpImagegenTestStatusSchema = z.object({
  passed: z.boolean(),
  reason: z.string().optional(),
  testedAt: z.string(),
});

export const mcpImagegenStatusOutputSchema = z.object({
  enabled: z.boolean(),
  engine: z.enum(IMAGE_ENGINES).describe("Mesin yang membuat gambar: Codex atau ComfyUI milik user."),
  state: z.enum(IMAGEGEN_STATES),
  accountId: z.string().optional().describe("Akun Codex yang dipakai Generate; kosong berarti login sistem."),
  ready: z.boolean(),
  canTest: z.boolean(),
  version: z.string().optional(),
  reason: z.string().optional(),
  test: mcpImagegenTestStatusSchema.optional(),
  checkedAt: z.string(),
  supportedMenus: z.array(z.enum(supportedMenus)),
  supportedRatios: z.array(z.enum(IMAGE_RATIOS)),
});

export const mcpGenerationOutputSchema = mcpGenerationSchema;

export type McpImagegenStatusView = z.infer<typeof mcpImagegenStatusOutputSchema>;
export type McpGenerationView = z.infer<typeof mcpGenerationOutputSchema>;

// ---------- Helpers ----------

interface InFlightGeneration {
  payloadHash: string;
  promise: Promise<McpGenerationView>;
}

const inFlightByStore = new WeakMap<Store, Map<string, InFlightGeneration>>();

function inFlightMap(store: Store): Map<string, InFlightGeneration> {
  let map = inFlightByStore.get(store);
  if (!map) {
    map = new Map();
    inFlightByStore.set(store, map);
  }
  return map;
}

/** An absent `engine` is left out of the JSON, so requests recorded before it existed still match. */
function generationPayloadHash({ jobId, panelIndex, ratio, engine }: z.infer<typeof generateImageInputSchema>): string {
  return createHash("sha256")
    .update(JSON.stringify({ jobId, panelIndex, ratio, engine }))
    .digest("hex");
}

function resolveTimeoutMs(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) throw new Error("Batas waktu operasi tidak valid.");
  return value;
}

function createDeadline(services: ImagegenMcpServices) {
  const callTimeoutMs =
    services.callTimeoutMs !== undefined ? resolveTimeoutMs(services.callTimeoutMs, DEFAULT_MCP_CALL_TIMEOUT_MS) : null;
  const startedAt = Date.now();
  return (requestedMs: number, timeoutMessage: string): number => {
    if (callTimeoutMs === null) return requestedMs;
    const remaining = callTimeoutMs - (Date.now() - startedAt);
    if (remaining <= 0) throw new Error(timeoutMessage);
    return Math.min(requestedMs, remaining);
  };
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string,
  controller?: AbortController,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort(new Error(timeoutMessage));
      reject(new Error(timeoutMessage));
    }, ms);
  });
  // Prevent unhandled rejection if the underlying promise fails after timeout wins.
  void promise.catch(() => {});
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function collectSecrets(studio?: ImagegenMcpStudio): { secrets: string[]; storeDir?: string } {
  if (!studio?.db) return { secrets: [] };
  let secrets: string[] = [];
  try {
    secrets = studio.db
      .connections()
      .map((c) => c.apiKey)
      .filter((key): key is string => typeof key === "string" && key.length > 0);
  } catch {
    secrets = [];
  }
  const envKey = process.env.PROMPT_STUDIO_API_KEY;
  if (envKey) secrets.push(envKey);
  return { secrets, ...(typeof studio.db.dir === "string" ? { storeDir: studio.db.dir } : {}) };
}

function redactSensitiveText(text: string, secrets: string[] = [], storeDir?: string): string {
  let out = text;
  if (storeDir) out = out.replaceAll(storeDir, "[PATH]");
  for (const secret of secrets) {
    if (secret) out = out.replaceAll(secret, "[REDACTED]");
  }
  return out
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+\b/gi, "Bearer [REDACTED]")
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[REDACTED]@")
    .replace(/\b([A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)\s*=\s*)([^\s'"]+)/gi, "$1[REDACTED]")
    .replace(/\/(?:Users|home|tmp|var|private|opt|etc|usr|Volumes|Applications)(?:\/[^\s'",;)\]]+)+/g, "[PATH]")
    .replace(/~\/[^\s'",;)\]]+/g, "[PATH]")
    .replace(/[A-Za-z]:\\(?:[^\s'",;)\]]+\\?)+/g, "[PATH]")
    .replace(/\\\\[^\s'",;)\]]+(?:\\[^\s'",;)\]]+)*/g, "[PATH]");
}

const FS_ERROR_MESSAGES: Record<string, string> = {
  ENOENT: "File tidak ditemukan.",
  EACCES: "Izin akses file ditolak.",
  EPERM: "Izin operasi file ditolak.",
  EISDIR: "Path menunjuk ke folder, bukan file.",
  ENOTDIR: "Bagian dari path bukan merupakan folder.",
};

function formatErrorMessage(
  error: unknown,
  fallback: string,
  secrets: string[] = [],
  storeDir?: string,
): string {
  if (error instanceof z.ZodError) {
    const first = error.issues[0]?.message;
    return first ? redactSensitiveText(first, secrets, storeDir) : fallback;
  }
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    const fsMessage = FS_ERROR_MESSAGES[code];
    if (fsMessage) return fsMessage;
  }
  if (error instanceof Error) {
    const clean = redactSensitiveText(error.message, secrets, storeDir).trim();
    return clean || fallback;
  }
  return fallback;
}

function projectImagegenStatus(
  status: ImagegenStatus,
  secrets: string[] = [],
  storeDir?: string,
): McpImagegenStatusView {
  const reason = status.reason !== undefined ? redactSensitiveText(status.reason, secrets, storeDir) : undefined;
  const testReason =
    status.test?.reason !== undefined ? redactSensitiveText(status.test.reason, secrets, storeDir) : undefined;
  return mcpImagegenStatusOutputSchema.parse({
    enabled: status.enabled,
    engine: status.engine,
    state: status.state,
    ...(status.accountId !== undefined ? { accountId: status.accountId } : {}),
    ready: status.enabled && status.state === "ready" && !failedTestBlocks(status),
    canTest: status.state === "ready",
    ...(status.version !== undefined ? { version: status.version } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(status.test
      ? {
          test: {
            passed: status.test.passed,
            ...(testReason !== undefined ? { reason: testReason } : {}),
            testedAt: status.test.testedAt,
          },
        }
      : {}),
    checkedAt: status.checkedAt,
    supportedMenus: [...supportedMenus],
    supportedRatios: [...IMAGE_RATIOS],
  });
}

function projectGeneration(
  generation: Generation,
  secrets: string[] = [],
  storeDir?: string,
): McpGenerationView {
  const error =
    generation.error !== undefined ? redactSensitiveText(generation.error, secrets, storeDir) : undefined;
  const sentPrompt = redactSensitiveText(generation.sent.prompt, secrets, storeDir);
  return mcpGenerationOutputSchema.parse({
    ...generation,
    ...(error !== undefined ? { error } : {}),
    sent: {
      prompt: sentPrompt,
      attachments: generation.sent.attachments.map((att) => ({
        order: att.order,
        name: att.name,
      })),
    },
  });
}

function buildGenerateConfirmOptions(
  snapshot: GenerationSnapshot,
  locale: Locale,
  secrets: string[],
  storeDir?: string,
): ImagegenConfirmOptions {
  const t = (id: string, en: string) => translate(locale, id, en);
  const jobCode = `JOB ${String(snapshot.jobNumber).padStart(3, "0")}`;
  const jobLabel = snapshot.jobName ? `${jobCode} (${confirmationLabel(redactSensitiveText(snapshot.jobName, secrets, storeDir))})` : jobCode;
  const attachmentsText = snapshot.attachments.length
    ? snapshot.attachments.map(a => `${a.order}. ${a.label} — ${confirmationLabel(redactSensitiveText(a.name, secrets, storeDir))}`).join("\n")
    : t("Tidak ada", "None");
  const ratio = !picksGenerateRatio(snapshot.menu) ? t("mengikuti prompt", "follows the prompt") : snapshot.ratio === "auto" ? t("Otomatis", "Automatic") : snapshot.ratio;
  const menu = { character: t("Karakter", "Character"), composer: "Composer", reverse: "Reverse" }[snapshot.menu];
  const count = snapshot.attachments.length;
  return {
    title: t("Konfirmasi Generate Gambar", "Confirm image generation"),
    message: snapshot.engine === "comfyui"
      ? t(
          `Buat 1 gambar lewat ComfyUI di ${snapshot.comfyUrl}? Prompt dan ${count} lampiran dikirim ke alamat itu. Rasio ${ratio}.`,
          `Generate one image with ComfyUI at ${snapshot.comfyUrl}? The prompt and ${count} ${count === 1 ? "attachment" : "attachments"} are sent to that address. Aspect ratio ${ratio}.`,
        )
      : t(
          `Buat 1 gambar dengan kuota Codex ChatGPT berbayar? Rasio ${ratio}. ${count} lampiran.`,
          `Generate one image using your paid ChatGPT Codex quota? Aspect ratio ${ratio}. ${count} ${count === 1 ? "attachment" : "attachments"}.`,
        ),
    detail: [
      `Menu: ${menu}`,
      `Job: ${jobLabel}`,
      `Panel: ${panelName(snapshot.menu, snapshot.panelIndex, locale)} (#${snapshot.panelIndex})`,
      `${t("Lampiran", "Attachments")} (${count}):\n${attachmentsText}`,
    ].join("\n\n"),
    prompt: redactSensitiveText(snapshot.sentPrompt, secrets, storeDir),
  };
}

function buildTestConfirmOptions(status: ImagegenStatus, locale: Locale): ImagegenConfirmOptions {
  const t = (id: string, en: string) => translate(locale, id, en);
  const comfy = status.engine === "comfyui";
  return {
    title: t("Konfirmasi Uji Generate Gambar", "Confirm image generation test"),
    message: comfy
      ? t(`Jalankan 1 uji generate lewat ComfyUI di ${status.comfyUrl}?`, `Run one image generation test with ComfyUI at ${status.comfyUrl}?`)
      : t("Jalankan 1 uji generate berbayar lewat Codex (gpt-image-2)?", "Run one image generation test with Codex (gpt-image-2)?"),
    detail: [
      `${comfy ? t("Versi ComfyUI", "ComfyUI version") : t("Versi Codex", "Codex version")}: ${status.version ?? "-"}`,
      t("Rasio: 1:1", "Aspect ratio: 1:1"),
      t("Lampiran: Tidak ada", "Attachments: None"),
      `${t("Prompt uji", "Test prompt")}:\n${IMAGEGEN_TEST_PROMPT}`,
      comfy
        ? t("Gambar hasil uji tidak disimpan.", "The test image is discarded.")
        : t("Uji ini memakai kuota Codex ChatGPT berbayar; gambar hasil uji tidak disimpan.", "This test uses your paid ChatGPT Codex quota. The test image is discarded."),
    ].join("\n\n"),
  };
}

async function requestNativeConfirmation(
  services: ImagegenMcpServices,
  options: ImagegenConfirmOptions,
  timeoutMs: number,
  denialMessage: string,
): Promise<void> {
  if (typeof services.confirm !== "function") {
    throw new Error("Konfirmasi pengguna tidak tersedia; tindakan dibatalkan.");
  }
  const controller = new AbortController();
  const signal = services.signal ? AbortSignal.any([services.signal, controller.signal]) : controller.signal;
  signal.throwIfAborted();
  let approved: unknown;
  try {
    approved = await withTimeout(
      Promise.resolve().then(() => services.confirm!(options, signal)),
      timeoutMs,
      "Konfirmasi pengguna melewati batas waktu.",
      controller,
    );
  } catch (error) {
    if (isConfirmationBusy(error) || (error instanceof Error && error.message === "Konfirmasi pengguna melewati batas waktu.")) {
      throw error;
    }
    throw new Error("Konfirmasi pengguna gagal atau dibatalkan.", { cause: error });
  }
  if (approved !== true) {
    throw new Error(denialMessage);
  }
  signal.throwIfAborted();
}

function parseWithIndonesianError<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Input permintaan imagegen tidak valid.");
  }
  return parsed.data;
}

// ---------- Private backend MCP dispatcher ----------

async function handleStatus(
  studio: ImagegenMcpStudio,
  data: unknown,
  services: ImagegenMcpServices,
  secrets: string[],
  storeDir?: string,
): Promise<McpImagegenStatusView> {
  const { refresh, engine } = parseWithIndonesianError(imagegenStatusInputSchema, data ?? {});
  const budget = createDeadline(services);
  const statusTimeoutMs = budget(
    resolveTimeoutMs(services.statusTimeoutMs, DEFAULT_STATUS_TIMEOUT_MS),
    "Pemeriksaan status generate gambar melewati batas waktu.",
  );
  const status = await withTimeout(
    studio.imagegen.getStatus(refresh ?? false, engine),
    statusTimeoutMs,
    "Pemeriksaan status generate gambar melewati batas waktu.",
  );
  return projectImagegenStatus(status, secrets, storeDir);
}

function handleGet(
  studio: ImagegenMcpStudio,
  data: unknown,
  secrets: string[],
  storeDir?: string,
): McpGenerationView {
  const { generationId } = parseWithIndonesianError(generationIdInputSchema, data);
  return projectGeneration(studio.db.generation(generationId), secrets, storeDir);
}

function handleCancel(
  studio: ImagegenMcpStudio,
  data: unknown,
  secrets: string[],
  storeDir?: string,
): McpGenerationView {
  const { generationId } = parseWithIndonesianError(generationIdInputSchema, data);
  return projectGeneration(studio.imagegen.cancel(generationId), secrets, storeDir);
}

async function handleGenerate(
  studio: ImagegenMcpStudio,
  data: unknown,
  services: ImagegenMcpServices,
  secrets: string[],
  storeDir?: string,
): Promise<McpGenerationView> {
  const input = parseWithIndonesianError(generateImageInputSchema, data);
  const { jobId, panelIndex, ratio, engine, requestId } = input;
  const payloadHash = generationPayloadHash(input);
  const budget = createDeadline(services);
  const statusTimeoutMs = resolveTimeoutMs(services.statusTimeoutMs, DEFAULT_STATUS_TIMEOUT_MS);
  const confirmTimeoutMs = resolveTimeoutMs(services.confirmTimeoutMs, DEFAULT_CONFIRM_TIMEOUT_MS);

  if (requestId !== undefined) {
    const existing = studio.db.generationRequest(requestId);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new Error("ID permintaan sudah digunakan dengan payload berbeda.");
      }
      return projectGeneration(studio.db.generation(existing.generationId), secrets, storeDir);
    }

    const inFlight = inFlightMap(studio.db);
    const active = inFlight.get(requestId);
    if (active) {
      if (active.payloadHash !== payloadHash) {
        throw new Error("ID permintaan sudah digunakan dengan payload berbeda.");
      }
      return active.promise;
    }

    const runPromise = executeAuthorizedGenerate().finally(() => {
      if (inFlight.get(requestId)?.promise === runPromise) {
        inFlight.delete(requestId);
      }
    });
    inFlight.set(requestId, { payloadHash, promise: runPromise });
    return runPromise;
  }

  return executeAuthorizedGenerate();

  async function executeAuthorizedGenerate(): Promise<McpGenerationView> {
    if (typeof services.confirm !== "function") {
      throw new Error("Konfirmasi pengguna tidak tersedia; generate gambar dari MCP ditolak.");
    }

    const initialSnapshot = await withTimeout(
      studio.imagegen.prepareGenerate(jobId, panelIndex, ratio, { engine, refreshStatus: true }),
      budget(statusTimeoutMs, "Pemeriksaan kesiapan generate gambar melewati batas waktu."),
      "Pemeriksaan kesiapan generate gambar melewati batas waktu.",
    );

    const confirmOptions = buildGenerateConfirmOptions(initialSnapshot, studio.db.appLocale(), secrets, storeDir);
    await requestNativeConfirmation(
      services,
      confirmOptions,
      budget(confirmTimeoutMs, "Konfirmasi pengguna melewati batas waktu."),
      "Generate gambar dibatalkan karena tidak disetujui pengguna.",
    );

    const submission = new AbortController();
    const signal = services.signal ? AbortSignal.any([services.signal, submission.signal]) : submission.signal;
    const submitTimeout = budget(statusTimeoutMs, "Validasi ulang generate gambar melewati batas waktu.");
    const generation = await withTimeout(
      studio.imagegen.generateFromSnapshot(
        initialSnapshot,
        requestId !== undefined ? { requestId, payloadHash } : undefined,
        signal,
      ),
      submitTimeout,
      "Validasi ulang generate gambar melewati batas waktu.",
      submission,
    );

    return projectGeneration(generation, secrets, storeDir);
  }
}

async function handleTest(
  studio: ImagegenMcpStudio,
  data: unknown,
  services: ImagegenMcpServices,
  secrets: string[],
  storeDir?: string,
): Promise<McpImagegenStatusView> {
  parseWithIndonesianError(testImagegenInputSchema, data ?? {});
  if (typeof services.confirm !== "function") {
    throw new Error("Konfirmasi pengguna tidak tersedia; uji generate dari MCP ditolak.");
  }

  const budget = createDeadline(services);
  const statusTimeoutMs = resolveTimeoutMs(services.statusTimeoutMs, DEFAULT_STATUS_TIMEOUT_MS);
  const confirmTimeoutMs = resolveTimeoutMs(services.confirmTimeoutMs, DEFAULT_CONFIRM_TIMEOUT_MS);
  const testTimeoutMs = resolveTimeoutMs(services.testTimeoutMs, DEFAULT_TEST_TIMEOUT_MS);

  const initialStatus = await withTimeout(
    studio.imagegen.getStatus(true),
    budget(statusTimeoutMs, "Pemeriksaan kesiapan mesin generate melewati batas waktu."),
    "Pemeriksaan kesiapan mesin generate melewati batas waktu.",
  );
  if (initialStatus.state !== "ready") {
    throw new Error(initialStatus.reason ?? "Mesin generate belum siap.");
  }

  await requestNativeConfirmation(
    services,
    buildTestConfirmOptions(initialStatus, studio.db.appLocale()),
    budget(confirmTimeoutMs, "Konfirmasi pengguna melewati batas waktu."),
    "Uji generate dibatalkan karena tidak disetujui pengguna.",
  );

  const rechecked = await withTimeout(
    studio.imagegen.getStatus(true),
    budget(statusTimeoutMs, "Validasi ulang kesiapan mesin generate melewati batas waktu."),
    "Validasi ulang kesiapan mesin generate melewati batas waktu.",
  );
  if (rechecked.state !== "ready") {
    throw new Error(rechecked.reason ?? "Mesin generate belum siap.");
  }
  if (rechecked.engine !== initialStatus.engine || (rechecked.engine === "comfyui" && rechecked.comfyUrl !== initialStatus.comfyUrl)) {
    throw new Error("Mesin generate atau alamatnya berubah saat menunggu konfirmasi. Uji generate dibatalkan.");
  }

  const boundedTestMs = budget(testTimeoutMs, "Waktu uji generate gambar habis.");
  const testController = new AbortController();
  const signal = services.signal ? AbortSignal.any([services.signal, testController.signal]) : testController.signal;
  const nextStatus = await withTimeout(
    studio.imagegen.test({ signal, timeoutMs: boundedTestMs }),
    boundedTestMs,
    "Waktu uji generate gambar habis.",
    testController,
  );
  return projectImagegenStatus(nextStatus, secrets, storeDir);
}

/**
 * Menangani endpoint privat `/imagegen/*` untuk server MCP dari satu backend lokal.
 */
export async function handleImagegenMcp(
  studio: ImagegenMcpStudio,
  path: string,
  data: unknown,
  services: ImagegenMcpServices = {},
): Promise<unknown> {
  const { secrets, storeDir } = collectSecrets(studio);
  try {
    switch (path) {
      case IMAGEGEN_MCP_PATHS.status:
        return await handleStatus(studio, data, services, secrets, storeDir);
      case IMAGEGEN_MCP_PATHS.get:
        return handleGet(studio, data, secrets, storeDir);
      case IMAGEGEN_MCP_PATHS.cancel:
        return handleCancel(studio, data, secrets, storeDir);
      case IMAGEGEN_MCP_PATHS.generate:
        return await handleGenerate(studio, data, services, secrets, storeDir);
      case IMAGEGEN_MCP_PATHS.test:
        return await handleTest(studio, data, services, secrets, storeDir);
      default:
        throw new Error("Operasi generate gambar tidak dikenal.");
    }
  } catch (error) {
    throw new Error(formatErrorMessage(error, "Operasi generate gambar gagal.", secrets, storeDir), {
      cause: error,
    });
  }
}

// ---------- Public MCP tool registration ----------

function toolSuccess<T extends Record<string, unknown>>(structuredContent: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function toolError(error: unknown, fallback: string) {
  return {
    content: [{ type: "text" as const, text: formatErrorMessage(error, fallback) }],
    isError: true as const,
  };
}

/**
 * Mendaftarkan tool MCP tahap 3 untuk generate gambar (`Imagegen` D22, D45).
 */
export function registerImagegenTools(
  server: McpServer,
  call: ImagegenMcpCall,
  options: RegisterImagegenToolsOptions = {},
): void {
  const callTimeoutMs = resolveTimeoutMs(options.callTimeoutMs, DEFAULT_MCP_CALL_TIMEOUT_MS);

  function register(
    name: string,
    path: string,
    title: string,
    description: string,
    inputSchema: z.ZodObject,
    outputSchema: z.ZodObject,
    readOnly: boolean,
    usesQuota = false,
  ) {
    server.registerTool(name, {
      title, description, inputSchema, outputSchema,
      annotations: {
        readOnlyHint: readOnly,
        destructiveHint: false,
        idempotentHint: !usesQuota,
        openWorldHint: usesQuota,
      },
    }, async (data, context) => {
      const timeout = new AbortController();
      const signal = AbortSignal.any([context.mcpReq.signal, timeout.signal]);
      try {
        const result = await withTimeout(
          call(path, data, signal), callTimeoutMs, "Permintaan generate gambar melewati batas waktu.", timeout,
        );
        return toolSuccess(outputSchema.parse(result));
      } catch (error) {
        return toolError(error, `${title} gagal.`);
      }
    });
  }

  register("get_imagegen_status", IMAGEGEN_MCP_PATHS.status, "Cek Kesiapan Generate Gambar",
    "Memeriksa mesin generate bawaan atau yang disebut, kesiapannya, dan hasil uji terakhir tanpa memakai kuota.",
    imagegenStatusInputSchema, mcpImagegenStatusOutputSchema, true);
  register("get_generation", IMAGEGEN_MCP_PATHS.get, "Ambil Hasil Generate",
    "Mengambil status, prompt, urutan lampiran, dan ID Galeri hasil generate.",
    generationIdInputSchema, mcpGenerationOutputSchema, true);
  register("cancel_generation", IMAGEGEN_MCP_PATHS.cancel, "Batalkan Generate Gambar",
    "Membatalkan generate yang masih antre atau berjalan.",
    generationIdInputSchema, mcpGenerationOutputSchema, false);
  register("generate_image", IMAGEGEN_MCP_PATHS.generate, "Generate Gambar",
    "Mengajukan satu gambar dari panel Karakter, Composer, atau Reverse. Menunggu konfirmasi lokal atas mesin, prompt, rasio, dan lampiran yang akan dipakai.",
    generateImageInputSchema, mcpGenerationOutputSchema, false, true);
  register("test_imagegen", IMAGEGEN_MCP_PATHS.test, "Uji Generate Gambar",
    "Menjalankan satu uji (memakai kuota bila lewat Codex) setelah pengguna menyetujui dialog lokal. Gambar uji dibuang.",
    testImagegenInputSchema, mcpImagegenStatusOutputSchema, false, true);
}
