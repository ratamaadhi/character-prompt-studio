import { translate, type Locale } from "../core/locale.ts";
import { createHash, randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { IMAGE_RATIOS } from "../core/prompt/ratio.ts";
import type { CliRunnerId } from "../core/runner/detect.ts";
import { affectedJobsText, uploadRefReason } from "../lib/upload-ref-reason.ts";
import type { ConnectionView, DeleteResult, GalleryItem, JobSummary, Upload } from "./contract.ts";
import { failedTestBlocks } from "../core/runner/imagegen-availability.ts";
import { mcpImagegenStatusOutputSchema, type McpImagegenStatusView } from "./mcp-imagegen.ts";
import { isAbsoluteLocalPath } from "./mcp-operations.ts";
import { confirmationLabel, isConfirmationBusy } from "./mcp-services.ts";
import {
  mcpConnectionViewSchema,
  mcpYtdlpStatusSchema,
  redactSensitiveText,
} from "./mcp-workspace-tools.ts";
import { withMediaLocale } from "./media-text.server.ts";
import type { Service } from "./service.server.ts";
import type { Connection, Store } from "./store.server.ts";
import { isHosted } from "./url-import.server.ts";

export const ADMIN_MCP_PATHS = {
  runnerPathSet: "/admin/runners/set-path",
  runnerPathReset: "/admin/runners/reset-path",
  connectionCreate: "/admin/connections/create",
  connectionUpdate: "/admin/connections/update",
  connectionDelete: "/admin/connections/delete",
  imagegenSetEnabled: "/admin/imagegen/set-enabled",
  imagegenSetAccount: "/admin/imagegen/set-account",
  ytdlpUpdate: "/admin/ytdlp/update",
  ytdlpRemove: "/admin/ytdlp/remove",
  characterDelete: "/admin/characters/delete",
  jobsDelete: "/admin/jobs/delete",
  archiveEmpty: "/admin/archive/empty",
  trashDelete: "/admin/trash/delete",
  trashEmpty: "/admin/trash/empty",
} as const;

const DEFAULT_APPROVAL_TTL_MS = 60_000;
const DEFAULT_CONFIRM_TIMEOUT_MS = 60_000;
const DEFAULT_CREDENTIAL_TIMEOUT_MS = 120_000;
const DEFAULT_MCP_CALL_TIMEOUT_MS = 180_000;

const cliRunnerIds = [
  "claude-code",
  "codex",
  "opencode",
  "antigravity",
] as const satisfies readonly CliRunnerId[];

const CLI_RUNNER_LABELS: Record<CliRunnerId, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  antigravity: "Antigravity",
};

export interface AdminPromptOptions {
  title: string;
  message: string;
  detail?: string;
}

export interface AdminMcpServices {
  signal?: AbortSignal;
  confirm?: (options: AdminPromptOptions, signal?: AbortSignal) => Promise<boolean>;
  requestCredential?: (options: AdminPromptOptions, signal?: AbortSignal) => Promise<string | null>;
  confirmTimeoutMs?: number;
  credentialTimeoutMs?: number;
  approvalTtlMs?: number;
  callTimeoutMs?: number;
  now?: () => number;
}

export type AdminMcpCall = (path: string, data: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;

export interface RegisterAdminToolsOptions {
  callTimeoutMs?: number;
}

export type AdminMcpStudio = Pick<Service, "db" | "imagegen" | "urlImport" | "deleteUploads" | "deleteJobs" | "list" | "listGallery" | "uploadReferences">;

const nonEmptyString = (message: string) => z.string().trim().min(1, message);

// ---------- Input schemas (strict, never accept API keys or approval flags) ----------

export const setRunnerPathInputSchema = z.strictObject({
  runnerId: z.enum(cliRunnerIds).describe("ID runner CLI (claude-code, codex, opencode, atau antigravity)."),
  path: nonEmptyString("Path manual runner wajib diisi.")
    .refine(isAbsoluteLocalPath, "Path manual runner harus berupa path absolut lokal.")
    .describe("Path absolut lokal ke berkas executable runner CLI."),
});

export const resetRunnerPathInputSchema = z.strictObject({
  runnerId: z.enum(cliRunnerIds).describe("ID runner CLI yang path manualnya akan direset ke deteksi PATH."),
});

export const createApiConnectionInputSchema = z.strictObject({
  name: nonEmptyString("Nama koneksi wajib diisi.").describe("Nama tampilan koneksi API."),
  baseUrl: nonEmptyString("Base URL koneksi wajib diisi.").describe(
    "URL dasar endpoint Chat Completions kompatibel OpenAI (http atau https).",
  ),
  defaultModel: nonEmptyString("Model default wajib diisi.").describe("ID model default untuk koneksi ini."),
});

export const updateApiConnectionInputSchema = z
  .strictObject({
    connectionId: nonEmptyString("connectionId wajib diisi.").describe("ID koneksi API tersimpan yang akan diperbarui."),
    name: nonEmptyString("Nama koneksi tidak boleh kosong.").optional().describe("Nama tampilan baru koneksi."),
    baseUrl: nonEmptyString("Base URL tidak boleh kosong.")
      .optional()
      .describe("Base URL baru; jika origin berubah, API key baru wajib dimasukkan lewat dialog kredensial lokal."),
    defaultModel: nonEmptyString("Model default tidak boleh kosong.")
      .optional()
      .describe("Model default baru untuk koneksi."),
    replaceApiKey: z
      .boolean()
      .optional()
      .describe("Set true untuk mengganti API key lewat dialog kredensial lokal meskipun origin URL sama."),
  })
  .superRefine((value, ctx) => {
    if (
      value.name === undefined &&
      value.baseUrl === undefined &&
      value.defaultModel === undefined &&
      value.replaceApiKey !== true
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Minimal satu perubahan koneksi wajib diisi.",
      });
    }
  });

export const deleteApiConnectionInputSchema = z.strictObject({
  connectionId: nonEmptyString("connectionId wajib diisi.").describe("ID koneksi API tersimpan yang akan dihapus."),
});

export const setImagegenEnabledInputSchema = z.strictObject({
  enabled: z.boolean().describe("true untuk mengaktifkan tombol Generate gambar, false untuk menonaktifkan."),
});

export const setImagegenAccountInputSchema = z.strictObject({
  accountId: z.string().trim().min(1).nullable().describe("accountId Codex dari list_runners, atau null untuk memakai login sistem."),
});

export const emptyAdminInputSchema = z.strictObject({});

export const deleteSavedCharacterInputSchema = z.strictObject({
  characterId: nonEmptyString("ID karakter wajib diisi.").describe("ID Karakter Tersimpan yang akan dihapus permanen."),
});

export const deleteArchivedJobsInputSchema = z.strictObject({
  jobIds: z
    .array(nonEmptyString("Setiap jobId wajib diisi."))
    .min(1, "Minimal satu jobId wajib diisi.")
    .max(200, "Maksimal 200 job per operasi.")
    .describe("Daftar ID job di Arsip yang akan dihapus permanen. / IDs of the archived jobs to delete permanently."),
});

export const deleteTrashItemsInputSchema = z.strictObject({
  uploadIds: z
    .array(nonEmptyString("Setiap uploadId wajib diisi."))
    .min(1, "Minimal satu uploadId wajib diisi.")
    .max(200, "Maksimal 200 media per operasi.")
    .describe("Daftar ID media di Sampah yang akan dihapus permanen (media Karakter Tersimpan dan job yang sedang berjalan tetap dilindungi, D32)."),
});

// ---------- Output schemas (safe projections only) ----------

export const mcpRunnerPathOutputSchema = z.object({
  runnerId: z.enum(cliRunnerIds),
  hasManualPath: z.boolean(),
});

export const mcpConnectionOutputSchema = mcpConnectionViewSchema;

export const mcpDeleteConnectionOutputSchema = z.object({
  deleted: z.boolean(),
  connectionId: z.string(),
});

export const mcpYtdlpUpdateOutputSchema = z.object({
  updated: z.boolean(),
  status: mcpYtdlpStatusSchema,
});

export const mcpYtdlpRemoveOutputSchema = z.object({
  removed: z.boolean(),
  status: mcpYtdlpStatusSchema,
});

export const mcpDeleteCharacterOutputSchema = z.object({
  deleted: z.boolean(),
  characterId: z.string(),
  name: z.string(),
});

export const mcpDeleteJobsOutputSchema = z.object({
  deleted: z.array(z.string()),
  rejected: z.array(z.object({ id: z.string(), number: z.number().optional(), reason: z.string() })),
  trashedUploadIds: z.array(z.string()),
});

export const mcpTrashRejectedItemSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  reason: z.string(),
});

export const mcpTrashDeleteOutputSchema = z.object({
  deleted: z.array(z.string()),
  rejected: z.array(mcpTrashRejectedItemSchema),
});

export type McpRunnerPathView = z.infer<typeof mcpRunnerPathOutputSchema>;
export type McpConnectionOutputView = z.infer<typeof mcpConnectionOutputSchema>;
export type McpDeleteConnectionView = z.infer<typeof mcpDeleteConnectionOutputSchema>;
export type McpYtdlpUpdateView = z.infer<typeof mcpYtdlpUpdateOutputSchema>;
export type McpYtdlpRemoveView = z.infer<typeof mcpYtdlpRemoveOutputSchema>;
export type McpDeleteCharacterView = z.infer<typeof mcpDeleteCharacterOutputSchema>;
export type McpDeleteJobsView = z.infer<typeof mcpDeleteJobsOutputSchema>;
export type McpTrashDeleteView = z.infer<typeof mcpTrashDeleteOutputSchema>;

// ---------- Redaction, validation & timeout helpers ----------

const FS_ERROR_MESSAGES: Record<string, string> = {
  ENOENT: "File tidak ditemukan.",
  EACCES: "Izin akses file ditolak.",
  EPERM: "Izin operasi file ditolak.",
  EISDIR: "Path menunjuk ke folder, bukan file.",
  ENOTDIR: "Bagian dari path bukan merupakan folder.",
};

function collectSecrets(studio?: AdminMcpStudio, extraSecrets: string[] = []): { secrets: string[]; storeDir?: string } {
  let secrets: string[] = [...extraSecrets];
  if (studio?.db) {
    try {
      const stored = studio.db
        .connections()
        .map((c) => c.apiKey)
        .filter((key): key is string => typeof key === "string" && key.length > 0);
      secrets = [...stored, ...secrets];
    } catch {
      // Ignore connection read failures during error formatting.
    }
  }
  const envKey = process.env.PROMPT_STUDIO_API_KEY;
  if (envKey) secrets.push(envKey);
  return {
    secrets: secrets.filter((s) => s.length > 0),
    ...(typeof studio?.db?.dir === "string" ? { storeDir: studio.db.dir } : {}),
  };
}

function sanitizeText(text: string, secrets: string[] = [], storeDir?: string): string {
  let out = redactSensitiveText(text);
  if (storeDir) out = out.replaceAll(storeDir, "[PATH]");
  for (const secret of secrets) {
    if (secret) out = out.replaceAll(secret, "[REDACTED]");
  }
  return out
    .replace(/\b([A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)\s*=\s*)([^\s'"]+)/gi, "$1[REDACTED]")
    .replace(/\/(?:Users|home|tmp|var|private|opt|etc|usr|Volumes|Applications)(?:\/[^\s'",;)\]]+)+/g, "[PATH]")
    .replace(/~\/[^\s'",;)\]]+/g, "[PATH]")
    .replace(/[A-Za-z]:\\(?:[^\s'",;)\]]+\\?)+/g, "[PATH]")
    .replace(/\\\\[^\s'",;)\]]+(?:\\[^\s'",;)\]]+)*/g, "[PATH]");
}

function formatErrorMessage(
  error: unknown,
  fallback: string,
  secrets: string[] = [],
  storeDir?: string,
): string {
  if (error instanceof z.ZodError) {
    const first = error.issues[0];
    if (first?.code === "unrecognized_keys") {
      return `Parameter tidak diizinkan (${first.keys.join(", ")}).`;
    }
    return first?.message ? sanitizeText(first.message, secrets, storeDir) : fallback;
  }
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    const fsMessage = FS_ERROR_MESSAGES[code];
    if (fsMessage) return fsMessage;
  }
  if (error instanceof Error) {
    const clean = sanitizeText(error.message, secrets, storeDir).trim();
    return clean || fallback;
  }
  return fallback;
}

function parseInput<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    if (first?.code === "unrecognized_keys") {
      throw new Error(`Parameter tidak diizinkan (${first.keys.join(", ")}).`);
    }
    throw new Error(first?.message ?? "Input permintaan administrasi tidak valid.");
  }
  return parsed.data;
}

function resolveTimeoutMs(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) throw new Error("Batas waktu operasi tidak valid.");
  return value;
}

function createDeadline(services: AdminMcpServices) {
  const callTimeoutMs =
    services.callTimeoutMs !== undefined ? resolveTimeoutMs(services.callTimeoutMs, DEFAULT_MCP_CALL_TIMEOUT_MS) : null;
  const startedAt = (services.now ?? Date.now)();
  return (requestedMs: number, timeoutMessage: string): number => {
    if (callTimeoutMs === null) return requestedMs;
    const remaining = callTimeoutMs - ((services.now ?? Date.now)() - startedAt);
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
  void promise.catch(() => {});
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function sha256Hex(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function assertValidRunnerLocalPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) throw new Error("Path manual runner wajib diisi.");
  if (trimmed.startsWith("\\\\") || !isAbsolute(trimmed)) {
    throw new Error("Masukkan path absolut lokal yang valid.");
  }
  return trimmed;
}

function normalizeAndValidateBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("Format Base URL tidak valid.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("URL koneksi tidak valid.");
  }
  return trimmed.replace(/\/+$/, "");
}

// ---------- Concurrency lock & short-lived one-time confirmation gate ----------

interface ConfirmationTicket {
  readonly id: string;
  readonly action: string;
  readonly snapshotHash: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  consumed: boolean;
}

interface MutationPlan<TSnapshot, TResult> {
  action: string;
  readSnapshot: () => Promise<TSnapshot> | TSnapshot;
  hashSnapshot: (snapshot: TSnapshot) => string;
  buildConfirm: (snapshot: TSnapshot) => AdminPromptOptions;
  execute: (snapshot: TSnapshot) => Promise<TResult> | TResult;
}

const lockTailByStore = new WeakMap<Store, Promise<void>>();

async function withStoreLock<T>(db: Store, fn: () => Promise<T>): Promise<T> {
  const previous = lockTailByStore.get(db) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(
    () => current,
    () => current,
  );
  lockTailByStore.set(db, tail);
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

function assertConfirmAvailable(services: AdminMcpServices): asserts services is AdminMcpServices & {
  confirm: NonNullable<AdminMcpServices["confirm"]>;
} {
  if (typeof services.confirm !== "function") {
    throw new Error("Konfirmasi lokal tidak tersedia; operasi administratif ditolak.");
  }
}

async function runConfirmedMutation<TSnapshot, TResult>(
  studio: AdminMcpStudio,
  services: AdminMcpServices,
  plan: MutationPlan<TSnapshot, TResult>,
  budget = createDeadline(services),
  precomputedInitial?: TSnapshot,
): Promise<TResult> {
  services.signal?.throwIfAborted();
  assertConfirmAvailable(services);

  const now = services.now ?? Date.now;
  const approvalTtlMs = resolveTimeoutMs(services.approvalTtlMs, DEFAULT_APPROVAL_TTL_MS);
  const confirmTimeoutMs = resolveTimeoutMs(services.confirmTimeoutMs, DEFAULT_CONFIRM_TIMEOUT_MS);
  const initialSnapshot = precomputedInitial ?? (await plan.readSnapshot());
  const initialHash = plan.hashSnapshot(initialSnapshot);
  services.signal?.throwIfAborted();

  const issuedAt = now();
  const ticket: ConfirmationTicket = {
    id: randomUUID(),
    action: plan.action,
    snapshotHash: initialHash,
    issuedAt,
    expiresAt: issuedAt + approvalTtlMs,
    consumed: false,
  };

  const confirmOptions = plan.buildConfirm(initialSnapshot);
  const controller = new AbortController();
  const confirmSignal = services.signal ? AbortSignal.any([services.signal, controller.signal]) : controller.signal;
  confirmSignal.throwIfAborted();

  const effectiveTimeoutMs = budget(
    Math.min(confirmTimeoutMs, approvalTtlMs),
    "Konfirmasi lokal melewati batas waktu.",
  );

  let approved: unknown;
  try {
    approved = await withTimeout(
      Promise.resolve().then(() => services.confirm(confirmOptions, confirmSignal)),
      effectiveTimeoutMs,
      "Konfirmasi lokal melewati batas waktu.",
      controller,
    );
  } catch (error) {
    ticket.consumed = true;
    if (isConfirmationBusy(error) || (error instanceof Error && error.message === "Konfirmasi lokal melewati batas waktu.")) {
      throw error;
    }
    throw new Error("Konfirmasi lokal gagal atau dibatalkan.", { cause: error });
  }

  if (approved !== true) {
    ticket.consumed = true;
    throw new Error("Operasi dibatalkan karena tidak disetujui pengguna.");
  }
  services.signal?.throwIfAborted();

  if (now() > ticket.expiresAt) {
    ticket.consumed = true;
    throw new Error("Konfirmasi lokal telah kedaluwarsa; operasi dibatalkan.");
  }

  return await withStoreLock(studio.db, async () => {
    services.signal?.throwIfAborted();
    if (ticket.consumed) {
      throw new Error("Konfirmasi lokal hanya berlaku satu kali dan sudah digunakan.");
    }
    ticket.consumed = true;
    if (now() > ticket.expiresAt) {
      throw new Error("Konfirmasi lokal telah kedaluwarsa; operasi dibatalkan.");
    }

    const currentSnapshot = await plan.readSnapshot();
    const currentHash = plan.hashSnapshot(currentSnapshot);
    if (currentHash !== ticket.snapshotHash) {
      throw new Error("Kondisi target berubah saat menunggu konfirmasi; operasi dibatalkan.");
    }
    services.signal?.throwIfAborted();
    if (now() > ticket.expiresAt) {
      throw new Error("Konfirmasi lokal telah kedaluwarsa; operasi dibatalkan.");
    }

    return await plan.execute(currentSnapshot);
  });
}

async function promptCredential(
  services: AdminMcpServices,
  options: AdminPromptOptions,
  budget: ReturnType<typeof createDeadline>,
  extraSecrets: string[],
): Promise<string> {
  services.signal?.throwIfAborted();
  if (typeof services.requestCredential !== "function") {
    throw new Error("Input kredensial lokal tidak tersedia; operasi koneksi API ditolak.");
  }
  const timeoutMs = budget(
    resolveTimeoutMs(services.credentialTimeoutMs, DEFAULT_CREDENTIAL_TIMEOUT_MS),
    "Input kredensial lokal melewati batas waktu.",
  );
  const controller = new AbortController();
  const signal = services.signal ? AbortSignal.any([services.signal, controller.signal]) : controller.signal;
  signal.throwIfAborted();

  let raw: unknown;
  try {
    raw = await withTimeout(
      Promise.resolve().then(() => services.requestCredential!(options, signal)),
      timeoutMs,
      "Input kredensial lokal melewati batas waktu.",
      controller,
    );
  } catch (error) {
    if (isConfirmationBusy(error) || (error instanceof Error && error.message === "Input kredensial lokal melewati batas waktu.")) {
      throw error;
    }
    throw new Error("Input kredensial lokal gagal atau dibatalkan.", { cause: error });
  }

  if (typeof raw === "string" && raw.length > 0) {
    extraSecrets.push(raw);
  }
  services.signal?.throwIfAborted();

  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    throw new Error("Pengisian API key dibatalkan atau kosong.");
  }
  if (trimmed !== raw) extraSecrets.push(trimmed);
  return trimmed;
}

// ---------- Safe projections ----------

function projectConnectionView(view: ConnectionView, secrets: string[], storeDir?: string): McpConnectionOutputView {
  return mcpConnectionOutputSchema.parse({
    id: view.id,
    name: sanitizeText(view.name, secrets, storeDir),
    baseUrl: sanitizeText(view.baseUrl, secrets, storeDir),
    defaultModel: view.defaultModel,
    maskedKey: view.maskedKey,
    ...(view.structuredMode !== undefined ? { structuredMode: view.structuredMode } : {}),
  });
}

function projectImagegenStatus(
  status: Awaited<ReturnType<AdminMcpStudio["imagegen"]["getStatus"]>>,
  secrets: string[],
  storeDir?: string,
): McpImagegenStatusView {
  const reason = status.reason !== undefined ? sanitizeText(status.reason, secrets, storeDir) : undefined;
  const testReason =
    status.test?.reason !== undefined ? sanitizeText(status.test.reason, secrets, storeDir) : undefined;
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
    supportedMenus: ["character", "composer", "reverse"],
    supportedRatios: [...IMAGE_RATIOS],
  });
}

function projectYtdlpStatus(status: Awaited<ReturnType<AdminMcpStudio["urlImport"]["status"]>>) {
  return mcpYtdlpStatusSchema.parse({
    hosted: false,
    installed: status.installed,
    ...(status.system !== undefined ? { system: status.system } : {}),
    ...(status.version !== undefined ? { version: status.version } : {}),
    ...(status.checkedAt !== undefined ? { checkedAt: status.checkedAt } : {}),
  });
}

// ---------- Snapshot helpers ----------

function connectionDigest(c: Connection) {
  return {
    id: c.id,
    name: c.name,
    baseUrl: c.baseUrl,
    defaultModel: c.defaultModel,
    keyHash: sha256Hex(c.apiKey),
    structuredMode: c.structuredMode ?? null,
  };
}

interface TrashCandidate {
  id: string;
  name: string;
  sha256: string | null;
  trashedAt: string | null;
  refReason: string | null;
  usedBy: GalleryItem["usedBy"];
}

function buildTrashDeleteConfirmOptions(
  title: string,
  message: string,
  candidates: TrashCandidate[],
  locale: Locale,
  secrets: string[],
  storeDir?: string,
): AdminPromptOptions {
  const t = (id: string, en: string) => translate(locale, id, en);
  const deletable = candidates.filter((c) => c.refReason === null);
  const blocked = candidates.filter((c) => c.refReason !== null);
  const affected = affectedJobsText(deletable, locale);
  const previewNames = deletable
    .slice(0, 10)
    .map((c) => `- ${confirmationLabel(sanitizeText(c.name, secrets, storeDir))} (${c.id})`)
    .join("\n");
  const extraCount = deletable.length > 10 ? t(`\n… dan ${deletable.length - 10} media lainnya.`, `\n… and ${deletable.length - 10} more files.`) : "";
  const blockedText =
    blocked.length > 0
      ? t(`\n\nDilewati karena sedang dipakai atau belum di Sampah (${blocked.length}):\n`, `\n\nSkipped because the files are in use or outside Trash (${blocked.length}):\n`) +
        blocked
          .slice(0, 5)
          .map((c) => `- ${confirmationLabel(sanitizeText(c.name, secrets, storeDir))}: ${confirmationLabel(sanitizeText(c.refReason!, secrets, storeDir))}`)
          .join("\n")
      : "";
  return {
    title,
    message,
    detail: [
      t(`Media yang akan dihapus permanen (${deletable.length}):`, `Files to permanently delete (${deletable.length}):`),
      previewNames + extraCount + (affected ? `\n\n${affected}` : "") + blockedText,
      t("\nBerkas akan dihapus permanen dari disk dan tidak dapat dikembalikan.", "\nThese files will be permanently removed from disk."),
    ].join("\n"),
  };
}

// ---------- Individual handlers ----------

async function handleSetRunnerPath(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpRunnerPathView> {
  const { runnerId, path } = parseInput(setRunnerPathInputSchema, data);
  const nextPath = assertValidRunnerLocalPath(path);
  return await runConfirmedMutation(studio, services, {
    action: "runner-path-set",
    readSnapshot: () => ({ previousPath: studio.db.runnerPaths()[runnerId] ?? null }),
    hashSnapshot: (snap) => sha256Hex({ action: "runner-path-set", runnerId, previousPath: snap.previousPath, nextPath }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Atur Path Runner", "Confirm runner path"),
      message: studio.db.uiText(`Atur path manual runner ${CLI_RUNNER_LABELS[runnerId]}?`, `Set a manual path for ${CLI_RUNNER_LABELS[runnerId]}?`),
      detail: [
        `Runner: ${CLI_RUNNER_LABELS[runnerId]} (${runnerId})`,
        studio.db.uiText(`Path sebelumnya: ${snap.previousPath ?? "(otomatis dari PATH)"}`, `Previous path: ${snap.previousPath ?? "(automatically detected from PATH)"}`),
        studio.db.uiText(`Path baru: ${nextPath}`, `New path: ${nextPath}`),
      ].join("\n"),
    }),
    execute: () => {
      studio.db.setRunnerPath(runnerId, nextPath);
      return mcpRunnerPathOutputSchema.parse({ runnerId, hasManualPath: true });
    },
  });
}

async function handleResetRunnerPath(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpRunnerPathView> {
  const { runnerId } = parseInput(resetRunnerPathInputSchema, data);
  return await runConfirmedMutation(studio, services, {
    action: "runner-path-reset",
    readSnapshot: () => ({ previousPath: studio.db.runnerPaths()[runnerId] ?? null }),
    hashSnapshot: (snap) => sha256Hex({ action: "runner-path-reset", runnerId, previousPath: snap.previousPath }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Reset Path Runner", "Confirm runner path reset"),
      message: studio.db.uiText(`Reset path manual runner ${CLI_RUNNER_LABELS[runnerId]} ke deteksi PATH?`, `Reset the ${CLI_RUNNER_LABELS[runnerId]} path to automatic detection?`),
      detail: [
        `Runner: ${CLI_RUNNER_LABELS[runnerId]} (${runnerId})`,
        studio.db.uiText(`Path manual saat ini: ${snap.previousPath ?? "(tidak diatur)"}`, `Current manual path: ${snap.previousPath ?? "(unset)"}`),
        studio.db.uiText("Setelah direset, aplikasi akan mencari CLI lewat PATH sistem.", "After resetting, the app looks for the CLI on the system PATH."),
      ].join("\n"),
    }),
    execute: () => {
      studio.db.setRunnerPath(runnerId, "");
      return mcpRunnerPathOutputSchema.parse({ runnerId, hasManualPath: false });
    },
  });
}

async function handleCreateConnection(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
  extraSecrets: string[],
): Promise<McpConnectionOutputView> {
  assertConfirmAvailable(services);
  const input = parseInput(createApiConnectionInputSchema, data);
  const cleanName = input.name.trim();
  const normalizedUrl = normalizeAndValidateBaseUrl(input.baseUrl);
  const cleanModel = input.defaultModel.trim();
  const budget = createDeadline(services);

  const readSnapshot = () =>
    studio.db
      .connections()
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(connectionDigest);
  const hashSnapshot = (snap: ReturnType<typeof readSnapshot>) =>
    sha256Hex({ action: "connection-create", connections: snap, name: cleanName, baseUrl: normalizedUrl, defaultModel: cleanModel });

  const initialSnapshot = readSnapshot();
  const initialHash = hashSnapshot(initialSnapshot);

  const apiKey = await promptCredential(
    services,
    {
      title: studio.db.uiText("Masukkan API Key Koneksi Baru", "Enter the API key for the new connection"),
      message: studio.db.uiText(`Masukkan API key untuk koneksi "${confirmationLabel(cleanName)}".`, `Enter the API key for "${confirmationLabel(cleanName)}".`),
      detail: studio.db.uiText(`Endpoint: ${normalizedUrl}\nModel default: ${confirmationLabel(cleanModel)}\nAPI key disimpan lokal (0600) dan tidak pernah dikirim ke model.`, `Endpoint: ${normalizedUrl}\nDefault model: ${confirmationLabel(cleanModel)}\nThe API key is stored locally (0600) and never sent to the model.`),
    },
    budget,
    extraSecrets,
  );

  // Fail fast before confirmation if connections changed while user entered credential.
  if (hashSnapshot(readSnapshot()) !== initialHash) {
    throw new Error("Daftar koneksi berubah saat memasukkan kredensial; operasi dibatalkan.");
  }

  return await runConfirmedMutation(
    studio,
    services,
    {
      action: "connection-create",
      readSnapshot,
      hashSnapshot,
      buildConfirm: () => ({
        title: studio.db.uiText("Konfirmasi Tambah Koneksi API", "Confirm new API connection"),
        message: studio.db.uiText(`Simpan koneksi API "${confirmationLabel(cleanName)}"?`, `Save the API connection "${confirmationLabel(cleanName)}"?`),
        detail: [
          studio.db.uiText(`Nama: ${confirmationLabel(cleanName)}`, `Name: ${confirmationLabel(cleanName)}`),
          `Base URL: ${normalizedUrl}`,
          studio.db.uiText(`Model default: ${confirmationLabel(cleanModel)}`, `Default model: ${confirmationLabel(cleanModel)}`),
          studio.db.uiText("API key: Diisi melalui dialog kredensial lokal (tidak ditampilkan).", "API key: Entered in the local credential dialog and hidden here."),
        ].join("\n"),
      }),
      execute: () => {
        const view = studio.db.saveConnection({
          name: cleanName,
          baseUrl: normalizedUrl,
          defaultModel: cleanModel,
          apiKey,
        });
        const { secrets, storeDir } = collectSecrets(studio, extraSecrets);
        return projectConnectionView(view, secrets, storeDir);
      },
    },
    budget,
    initialSnapshot,
  );
}

async function handleUpdateConnection(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
  extraSecrets: string[],
): Promise<McpConnectionOutputView> {
  assertConfirmAvailable(services);
  const input = parseInput(updateApiConnectionInputSchema, data);
  if (input.connectionId === "env") {
    throw new Error("Koneksi env tidak dapat diubah di sini.");
  }
  const budget = createDeadline(services);

  const readTarget = () => {
    const existing = studio.db.connection(input.connectionId);
    const nextName = input.name?.trim() ?? existing.name;
    const nextBaseUrl = normalizeAndValidateBaseUrl(input.baseUrl ?? existing.baseUrl);
    const nextDefaultModel = input.defaultModel?.trim() ?? existing.defaultModel;
    const oldOrigin = new URL(existing.baseUrl).origin;
    const newOrigin = new URL(nextBaseUrl).origin;
    const originChanged = oldOrigin !== newOrigin;
    const needsNewKey = originChanged || input.replaceApiKey === true || !existing.apiKey;
    return {
      existing,
      nextName,
      nextBaseUrl,
      nextDefaultModel,
      oldOrigin,
      newOrigin,
      originChanged,
      needsNewKey,
    };
  };

  const hashSnapshot = (snap: ReturnType<typeof readTarget>) =>
    sha256Hex({
      action: "connection-update",
      existing: connectionDigest(snap.existing),
      nextName: snap.nextName,
      nextBaseUrl: snap.nextBaseUrl,
      nextDefaultModel: snap.nextDefaultModel,
      originChanged: snap.originChanged,
      needsNewKey: snap.needsNewKey,
    });

  const initialSnapshot = readTarget();
  const initialHash = hashSnapshot(initialSnapshot);

  let newApiKey: string | undefined;
  if (initialSnapshot.needsNewKey) {
    const reasonText = initialSnapshot.originChanged
      ? studio.db.uiText(`Origin endpoint berubah dari ${initialSnapshot.oldOrigin} ke ${initialSnapshot.newOrigin}. Demi keamanan, masukkan API key baru.`, `The endpoint origin changed from ${initialSnapshot.oldOrigin} to ${initialSnapshot.newOrigin}. Enter a new API key.`)
      : studio.db.uiText(`Masukkan API key baru untuk koneksi "${confirmationLabel(initialSnapshot.nextName)}".`, `Enter a new API key for "${confirmationLabel(initialSnapshot.nextName)}".`);
    newApiKey = await promptCredential(
      services,
      {
        title: studio.db.uiText("Masukkan API Key Koneksi", "Enter the API key"),
        message: studio.db.uiText(`Masukkan API key untuk koneksi "${confirmationLabel(initialSnapshot.nextName)}".`, `Enter the API key for "${confirmationLabel(initialSnapshot.nextName)}".`),
        detail: studio.db.uiText(`${reasonText}\nEndpoint tujuan: ${initialSnapshot.nextBaseUrl}`, `${reasonText}\nTarget endpoint: ${initialSnapshot.nextBaseUrl}`),
      },
      budget,
      extraSecrets,
    );

    if (hashSnapshot(readTarget()) !== initialHash) {
      throw new Error("Koneksi berubah saat memasukkan kredensial; operasi dibatalkan.");
    }
  }

  return await runConfirmedMutation(
    studio,
    services,
    {
      action: "connection-update",
      readSnapshot: readTarget,
      hashSnapshot,
      buildConfirm: (snap) => {
        const keyNote = snap.needsNewKey
          ? studio.db.uiText("API key: Key baru diisi melalui dialog kredensial lokal (tidak ditampilkan).", "API key: The new key was entered in the local credential dialog and is hidden here.")
          : studio.db.uiText("API key: Pertahankan key tersimpan pada origin yang sama.", "API key: Keep the saved key for the same origin.");
        return {
          title: studio.db.uiText("Konfirmasi Perbarui Koneksi API", "Confirm API connection update"),
          message: studio.db.uiText(`Perbarui koneksi API "${confirmationLabel(snap.existing.name)}"?`, `Update the API connection "${confirmationLabel(snap.existing.name)}"?`),
          detail: [
            `ID: ${snap.existing.id}`,
            studio.db.uiText(`Nama: ${confirmationLabel(snap.existing.name)} → ${confirmationLabel(snap.nextName)}`, `Name: ${confirmationLabel(snap.existing.name)} → ${confirmationLabel(snap.nextName)}`),
            `Base URL: ${snap.existing.baseUrl} → ${snap.nextBaseUrl}`,
            studio.db.uiText(`Model default: ${confirmationLabel(snap.existing.defaultModel)} → ${confirmationLabel(snap.nextDefaultModel)}`, `Default model: ${confirmationLabel(snap.existing.defaultModel)} → ${confirmationLabel(snap.nextDefaultModel)}`),
            keyNote,
          ].join("\n"),
        };
      },
      execute: (snap) => {
        const view = studio.db.saveConnection({
          id: snap.existing.id,
          name: snap.nextName,
          baseUrl: snap.nextBaseUrl,
          defaultModel: snap.nextDefaultModel,
          ...(newApiKey !== undefined ? { apiKey: newApiKey } : {}),
        });
        const { secrets, storeDir } = collectSecrets(studio, extraSecrets);
        return projectConnectionView(view, secrets, storeDir);
      },
    },
    budget,
    initialSnapshot,
  );
}

async function handleDeleteConnection(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpDeleteConnectionView> {
  const { connectionId } = parseInput(deleteApiConnectionInputSchema, data);
  if (connectionId === "env") {
    throw new Error("Koneksi env tidak dapat dihapus di sini.");
  }
  return await runConfirmedMutation(studio, services, {
    action: "connection-delete",
    readSnapshot: () => studio.db.connection(connectionId),
    hashSnapshot: (snap) => sha256Hex({ action: "connection-delete", existing: connectionDigest(snap) }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Hapus Koneksi API", "Confirm API connection deletion"),
      message: studio.db.uiText(`Hapus koneksi API "${confirmationLabel(snap.name)}" secara permanen?`, `Permanently delete the API connection "${confirmationLabel(snap.name)}"?`),
      detail: [
        `ID: ${snap.id}`,
        studio.db.uiText(`Nama: ${confirmationLabel(snap.name)}`, `Name: ${confirmationLabel(snap.name)}`),
        `Base URL: ${snap.baseUrl}`,
        studio.db.uiText(`Model default: ${confirmationLabel(snap.defaultModel)}`, `Default model: ${confirmationLabel(snap.defaultModel)}`),
      ].join("\n"),
    }),
    execute: (snap) => {
      studio.db.deleteConnection(snap.id);
      return mcpDeleteConnectionOutputSchema.parse({ deleted: true, connectionId: snap.id });
    },
  });
}

async function handleSetImagegenEnabled(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpImagegenStatusView> {
  const { enabled } = parseInput(setImagegenEnabledInputSchema, data);
  return await runConfirmedMutation(studio, services, {
    action: "imagegen-set-enabled",
    readSnapshot: () => studio.imagegen.getStatus(false),
    hashSnapshot: (snap) =>
      sha256Hex({ action: "imagegen-set-enabled", currentEnabled: snap.enabled, state: snap.state, targetEnabled: enabled }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Pengaturan Generate Gambar", "Confirm image generation setting"),
      message: enabled
        ? studio.db.uiText("Aktifkan fitur Generate gambar (Codex gpt-image-2)?", "Enable image generation with Codex (gpt-image-2)?")
        : studio.db.uiText("Nonaktifkan fitur Generate gambar (Codex gpt-image-2)?", "Disable image generation with Codex (gpt-image-2)?"),
      detail: [
        studio.db.uiText(`Status saat ini: ${snap.enabled ? "Aktif" : "Nonaktif"}`, `Current status: ${snap.enabled ? "Enabled" : "Disabled"}`),
        studio.db.uiText(`Status target: ${enabled ? "Aktif" : "Nonaktif"}`, `New status: ${enabled ? "Enabled" : "Disabled"}`),
        studio.db.uiText(`Kesiapan Codex: ${snap.state}${snap.version ? ` (${snap.version})` : ""}`, `Codex readiness: ${snap.state}${snap.version ? ` (${snap.version})` : ""}`),
      ].join("\n"),
    }),
    execute: async () => {
      const next = await studio.imagegen.setEnabled(enabled);
      const { secrets, storeDir } = collectSecrets(studio);
      return projectImagegenStatus(next, secrets, storeDir);
    },
  });
}

async function handleSetImagegenAccount(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpImagegenStatusView> {
  const { accountId } = parseInput(setImagegenAccountInputSchema, data);
  const nameOf = (id: string | undefined) => {
    const account = studio.db.agentAccounts().find((a) => a.id === id);
    return account ? confirmationLabel(account.name) : studio.db.uiText("login sistem", "system login");
  };
  return await runConfirmedMutation(studio, services, {
    action: "imagegen-set-account",
    readSnapshot: async () => {
      if (accountId) studio.imagegen.assertAccount(accountId);
      const { accountId: current } = await studio.imagegen.getStatus(false);
      return { current, currentName: nameOf(current), targetName: nameOf(accountId ?? undefined) };
    },
    hashSnapshot: (snap) => sha256Hex({ action: "imagegen-set-account", ...snap, target: accountId }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Akun Generate Gambar", "Confirm image generation account"),
      message: studio.db.uiText(`Pakai "${snap.targetName}" untuk Generate gambar?`, `Use "${snap.targetName}" to generate images?`),
      detail: studio.db.uiText(`Akun saat ini: ${snap.currentName}`, `Current account: ${snap.currentName}`),
    }),
    execute: async () => {
      const next = await studio.imagegen.setAccount(accountId ?? undefined);
      const { secrets, storeDir } = collectSecrets(studio);
      return projectImagegenStatus(next, secrets, storeDir);
    },
  });
}

async function handleUpdateYtdlp(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpYtdlpUpdateView> {
  parseInput(emptyAdminInputSchema, data ?? {});
  if (isHosted()) {
    throw new Error("Impor URL tidak tersedia dalam mode hosted.");
  }
  const readStatus = async () => {
    if (isHosted()) throw new Error("Impor URL tidak tersedia dalam mode hosted.");
    const status = await studio.urlImport.status();
    if (!status.installed) throw new Error("yt-dlp belum terpasang.");
    if (status.system) throw new Error("yt-dlp dikelola sistem dan tidak dapat diperbarui oleh aplikasi.");
    return status;
  };
  return await runConfirmedMutation(studio, services, {
    action: "ytdlp-update",
    readSnapshot: readStatus,
    hashSnapshot: (snap) =>
      sha256Hex({
        action: "ytdlp-update",
        installed: snap.installed,
        system: Boolean(snap.system),
        version: snap.version ?? null,
        checkedAt: snap.checkedAt ?? null,
      }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Pembaruan yt-dlp", "Confirm yt-dlp update"),
      message: studio.db.uiText("Periksa dan perbarui yt-dlp dari rilis resmi GitHub?", "Check for and install updates from the official yt-dlp GitHub releases?"),
      detail: [
        studio.db.uiText(`Versi saat ini: ${snap.version ?? "tidak diketahui"}`, `Current version: ${snap.version ?? "unknown"}`),
        studio.db.uiText(`Terakhir dicek: ${snap.checkedAt ?? "belum pernah"}`, `Last checked: ${snap.checkedAt ?? "never"}`),
        studio.db.uiText("Pembaruan diverifikasi dengan tanda tangan GPG dan SHA-256 resmi.", "Updates are verified with the official GPG signature and SHA-256 checksum."),
      ].join("\n"),
    }),
    execute: async () => {
      const updated = await withMediaLocale(() => studio.urlImport.update(), studio.db.appLocale());
      const next = await studio.urlImport.status();
      return mcpYtdlpUpdateOutputSchema.parse({ updated, status: projectYtdlpStatus(next) });
    },
  });
}

async function handleRemoveYtdlp(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpYtdlpRemoveView> {
  parseInput(emptyAdminInputSchema, data ?? {});
  if (isHosted()) {
    throw new Error("Impor URL tidak tersedia dalam mode hosted.");
  }
  const readStatus = async () => {
    if (isHosted()) throw new Error("Impor URL tidak tersedia dalam mode hosted.");
    const status = await studio.urlImport.status();
    if (!status.installed) throw new Error("yt-dlp belum terpasang.");
    if (status.system) throw new Error("yt-dlp dikelola sistem dan tidak dapat dihapus oleh aplikasi.");
    return status;
  };
  return await runConfirmedMutation(studio, services, {
    action: "ytdlp-remove",
    readSnapshot: readStatus,
    hashSnapshot: (snap) =>
      sha256Hex({
        action: "ytdlp-remove",
        installed: snap.installed,
        system: Boolean(snap.system),
        version: snap.version ?? null,
        checkedAt: snap.checkedAt ?? null,
      }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Hapus yt-dlp", "Confirm yt-dlp removal"),
      message: studio.db.uiText("Hapus binary yt-dlp yang dikelola aplikasi?", "Remove the yt-dlp binary managed by the app?"),
      detail: [
        studio.db.uiText(`Versi terpasang: ${snap.version ?? "tidak diketahui"}`, `Installed version: ${snap.version ?? "unknown"}`),
        studio.db.uiText("Jika dihapus, impor URL berikutnya akan meminta persetujuan ulang untuk mengunduh yt-dlp.", "The next URL import will ask for permission to download yt-dlp again."),
      ].join("\n"),
    }),
    execute: async () => {
      await studio.urlImport.remove();
      const next = await studio.urlImport.status();
      return mcpYtdlpRemoveOutputSchema.parse({ removed: !next.installed, status: projectYtdlpStatus(next) });
    },
  });
}

async function handleDeleteSavedCharacter(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpDeleteCharacterView> {
  const { characterId } = parseInput(deleteSavedCharacterInputSchema, data);
  const { secrets, storeDir } = collectSecrets(studio);
  return await runConfirmedMutation(studio, services, {
    action: "character-delete",
    readSnapshot: () => studio.db.character(characterId),
    hashSnapshot: (snap) => sha256Hex({ action: "character-delete", character: snap }),
    buildConfirm: (snap) => ({
      title: studio.db.uiText("Konfirmasi Hapus Karakter Tersimpan", "Confirm saved character deletion"),
      message: studio.db.uiText(`Hapus Karakter Tersimpan "${confirmationLabel(sanitizeText(snap.name, secrets, storeDir))}" secara permanen?`, `Permanently delete the saved character "${confirmationLabel(sanitizeText(snap.name, secrets, storeDir))}"?`),
      detail: [
        `ID: ${snap.id}`,
        studio.db.uiText(`Identitas: ${confirmationLabel(sanitizeText(snap.identity, secrets, storeDir))}`, `Identity: ${confirmationLabel(sanitizeText(snap.identity, secrets, storeDir))}`),
        studio.db.uiText("Job lama yang sudah memakai karakter ini tetap menyimpan salinan identitasnya.", "Existing jobs that used this character keep a copy of the identity."),
      ].join("\n"),
    }),
    execute: (snap) => {
      studio.db.deleteCharacter(snap.id);
      return mcpDeleteCharacterOutputSchema.parse({
        deleted: true,
        characterId: snap.id,
        name: sanitizeText(snap.name, secrets, storeDir),
      });
    },
  });
}

async function handleDeleteTrashItems(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpTrashDeleteView> {
  const { uploadIds } = parseInput(deleteTrashItemsInputSchema, data);
  const uniqueIds = [...new Set(uploadIds)].sort((a, b) => a.localeCompare(b));
  return await deleteTrash(studio, services, {
    action: "trash-delete",
    title: studio.db.uiText("Konfirmasi Hapus Permanen Media", "Confirm permanent media deletion"),
    message: (count) => studio.db.uiText(`Hapus permanen ${count} media terpilih dari Sampah?`, `Permanently delete ${count} selected media files from Trash?`),
    readUploads: () => uniqueIds.map((id) => studio.db.upload(id).view),
  });
}

async function handleEmptyTrash(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpTrashDeleteView> {
  parseInput(emptyAdminInputSchema, data ?? {});
  return await deleteTrash(studio, services, {
    action: "trash-empty",
    title: studio.db.uiText("Konfirmasi Kosongkan Sampah", "Confirm emptying Trash"),
    message: (count) => studio.db.uiText(`Kosongkan Sampah dan hapus permanen ${count} media?`, `Empty Trash and permanently delete ${count} media files?`),
    readUploads: () => studio.listGallery(true).slice().sort((a, b) => a.id.localeCompare(b.id)),
  });
}

/** Confirms, then deletes media in Sampah; protected ones are reported back with the reason. */
async function deleteTrash(
  studio: AdminMcpStudio,
  services: AdminMcpServices,
  request: { action: string; title: string; message: (count: number) => string; readUploads: () => Upload[] },
): Promise<McpTrashDeleteView> {
  assertConfirmAvailable(services);
  services.signal?.throwIfAborted();
  const { secrets, storeDir } = collectSecrets(studio);
  const locale = studio.db.appLocale();

  const readCandidates = (): TrashCandidate[] => {
    const refs = studio.uploadReferences();
    return request.readUploads().map((upload) => {
      const usedBy = refs.get(upload.id) ?? { jobs: [], characters: [] };
      return {
        id: upload.id,
        name: upload.name,
        sha256: upload.sha256 ?? null,
        trashedAt: upload.trashedAt ?? null,
        refReason:
          uploadRefReason(usedBy, locale) ??
          (upload.trashedAt ? null : translate(locale, "Media belum berada di Sampah.", "Move this media to Trash before deleting it.")),
        usedBy,
      };
    });
  };
  const report = (snap: TrashCandidate[], result: DeleteResult) => {
    const nameById = new Map(snap.map((c) => [c.id, c.name]));
    return mcpTrashDeleteOutputSchema.parse({
      deleted: result.deleted,
      rejected: result.rejected.map((r) => ({
        id: r.id,
        ...(nameById.has(r.id) ? { name: sanitizeText(nameById.get(r.id)!, secrets, storeDir) } : {}),
        reason: sanitizeText(r.reason, secrets, storeDir),
      })),
    });
  };

  const initial = readCandidates();
  if (initial.every((c) => c.refReason !== null)) {
    return report(initial, { deleted: [], rejected: initial.map((c) => ({ id: c.id, reason: c.refReason! })) });
  }

  return await runConfirmedMutation(
    studio,
    services,
    {
      action: request.action,
      readSnapshot: readCandidates,
      hashSnapshot: (snap) => sha256Hex({ action: request.action, candidates: snap }),
      buildConfirm: (snap) =>
        buildTrashDeleteConfirmOptions(request.title, request.message(snap.filter((c) => c.refReason === null).length), snap, locale, secrets, storeDir),
      execute: async (snap) => report(snap, await studio.deleteUploads(snap.map((c) => c.id))),
    },
    createDeadline(services),
    initial,
  );
}

async function handleDeleteArchivedJobs(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpDeleteJobsView> {
  const { jobIds } = parseInput(deleteArchivedJobsInputSchema, data);
  const ids = new Set(jobIds);
  return await deleteArchivedJobs(studio, services, {
    action: "archive-delete",
    title: studio.db.uiText("Konfirmasi Hapus Permanen Job", "Confirm permanent job deletion"),
    message: (count) => studio.db.uiText(`Hapus permanen ${count} job terpilih dari Arsip?`, `Permanently delete ${count} selected jobs from Archive?`),
    ids: () => [...ids],
  });
}

async function handleEmptyArchive(
  studio: AdminMcpStudio,
  data: unknown,
  services: AdminMcpServices,
): Promise<McpDeleteJobsView> {
  parseInput(emptyAdminInputSchema, data ?? {});
  return await deleteArchivedJobs(studio, services, {
    action: "archive-empty",
    title: studio.db.uiText("Konfirmasi Kosongkan Arsip", "Confirm emptying Archive"),
    message: (count) => studio.db.uiText(`Kosongkan Arsip dan hapus permanen ${count} job?`, `Empty Archive and permanently delete ${count} jobs?`),
    ids: (archived) => archived.map((job) => job.id),
  });
}

const LISTED_JOBS = 10;

/** Confirms, then deletes archived jobs; the ones that must stay are reported back with the reason. */
async function deleteArchivedJobs(
  studio: AdminMcpStudio,
  services: AdminMcpServices,
  request: { action: string; title: string; message: (count: number) => string; ids: (archived: JobSummary[]) => string[] },
): Promise<McpDeleteJobsView> {
  assertConfirmAvailable(services);
  services.signal?.throwIfAborted();
  const { secrets, storeDir } = collectSecrets(studio);
  const t = (id: string, en: string) => studio.db.uiText(id, en);

  const readSnapshot = () => {
    const jobs = studio.list();
    const archived = jobs.filter((job) => job.archived);
    const ids = request.ids(archived);
    return { ids, archived: archived.filter((job) => ids.includes(job.id)), numbers: new Map(jobs.map((job) => [job.id, job.number])) };
  };
  type Snapshot = ReturnType<typeof readSnapshot>;
  const run = (snap: Snapshot) => {
    const result = studio.deleteJobs(snap.ids);
    return mcpDeleteJobsOutputSchema.parse({
      ...result,
      rejected: result.rejected.map((r) => ({ ...r, number: snap.numbers.get(r.id) })),
    });
  };

  const initial = readSnapshot();
  // Nothing in Arsip to delete, so there is nothing to confirm: only reasons come back.
  if (initial.archived.length === 0) return run(initial);

  return await runConfirmedMutation(
    studio,
    services,
    {
      action: request.action,
      readSnapshot,
      hashSnapshot: (snap) => sha256Hex({ action: request.action, ids: snap.ids, jobs: snap.archived }),
      buildConfirm: ({ archived }) => {
        const images = archived.reduce((sum, job) => sum + (job.galleryGenerationCount ?? 0), 0);
        const extra = archived.length - LISTED_JOBS;
        return {
          title: request.title,
          message: request.message(archived.length),
          detail: [
            ...archived.slice(0, LISTED_JOBS).map((job) => `- JOB ${String(job.number).padStart(3, "0")}${job.name ? ` ${confirmationLabel(sanitizeText(job.name, secrets, storeDir))}` : ""}`),
            ...(extra > 0 ? [t(`… dan ${extra} job lainnya.`, `… and ${extra} more jobs.`)] : []),
            "",
            t("Job beserta prompt dan analisisnya tidak dapat dikembalikan. Media yang dipakai tetap ada di Galeri.", "The jobs, their prompts and their analyses cannot be recovered. The media they used stays in Gallery."),
            ...(images > 0 ? [t(`${images} hasil generate dipindahkan ke Sampah.`, `Generated images moved to Trash: ${images}.`)] : []),
          ].join("\n"),
        };
      },
      execute: run,
    },
    createDeadline(services),
    initial,
  );
}

// ---------- Private backend MCP dispatcher ----------

/**
 * Menangani endpoint privat `/admin/*` untuk pengaturan dan operasi destruktif Prompt Studio.
 * Setiap mutasi memerlukan konfirmasi lokal sekali pakai yang terikat pada snapshot target
 * serta divalidasi ulang setelah disetujui.
 */
export async function handleAdminMcp(
  studio: AdminMcpStudio,
  path: string,
  data: unknown,
  services: AdminMcpServices = {},
): Promise<unknown> {
  const extraSecrets: string[] = [];
  try {
    switch (path) {
      case ADMIN_MCP_PATHS.runnerPathSet:
        return await handleSetRunnerPath(studio, data, services);
      case ADMIN_MCP_PATHS.runnerPathReset:
        return await handleResetRunnerPath(studio, data, services);
      case ADMIN_MCP_PATHS.connectionCreate:
        return await handleCreateConnection(studio, data, services, extraSecrets);
      case ADMIN_MCP_PATHS.connectionUpdate:
        return await handleUpdateConnection(studio, data, services, extraSecrets);
      case ADMIN_MCP_PATHS.connectionDelete:
        return await handleDeleteConnection(studio, data, services);
      case ADMIN_MCP_PATHS.imagegenSetEnabled:
        return await handleSetImagegenEnabled(studio, data, services);
      case ADMIN_MCP_PATHS.imagegenSetAccount:
        return await handleSetImagegenAccount(studio, data, services);
      case ADMIN_MCP_PATHS.ytdlpUpdate:
        return await handleUpdateYtdlp(studio, data, services);
      case ADMIN_MCP_PATHS.ytdlpRemove:
        return await handleRemoveYtdlp(studio, data, services);
      case ADMIN_MCP_PATHS.characterDelete:
        return await handleDeleteSavedCharacter(studio, data, services);
      case ADMIN_MCP_PATHS.jobsDelete:
        return await handleDeleteArchivedJobs(studio, data, services);
      case ADMIN_MCP_PATHS.archiveEmpty:
        return await handleEmptyArchive(studio, data, services);
      case ADMIN_MCP_PATHS.trashDelete:
        return await handleDeleteTrashItems(studio, data, services);
      case ADMIN_MCP_PATHS.trashEmpty:
        return await handleEmptyTrash(studio, data, services);
      default:
        throw new Error("Operasi administrasi MCP tidak dikenal.");
    }
  } catch (error) {
    const { secrets, storeDir } = collectSecrets(studio, extraSecrets);
    throw new Error(formatErrorMessage(error, "Operasi administrasi gagal.", secrets, storeDir), {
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
 * Mendaftarkan tool MCP tahap 4 untuk pengaturan administratif dan operasi destruktif.
 */
export function registerAdminTools(
  server: McpServer,
  call: AdminMcpCall,
  options: RegisterAdminToolsOptions = {},
): void {
  const callTimeoutMs = resolveTimeoutMs(options.callTimeoutMs, DEFAULT_MCP_CALL_TIMEOUT_MS);

  function register(
    name: string,
    path: string,
    title: string,
    description: string,
    inputSchema: z.ZodType,
    outputSchema: z.ZodType,
    destructive: boolean,
    openWorld = false,
  ) {
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: inputSchema as z.ZodObject,
        outputSchema: outputSchema as z.ZodObject,
        annotations: {
          readOnlyHint: false,
          destructiveHint: destructive,
          idempotentHint: false,
          openWorldHint: openWorld,
        },
      },
      async (data, context) => {
        const timeout = new AbortController();
        const signal = AbortSignal.any([context.mcpReq.signal, timeout.signal]);
        try {
          const result = await withTimeout(
            call(path, data as Record<string, unknown>, signal),
            callTimeoutMs,
            "Permintaan administrasi melewati batas waktu.",
            timeout,
          );
          return toolSuccess(outputSchema.parse(result) as Record<string, unknown>);
        } catch (error) {
          return toolError(error, `${title} gagal.`);
        }
      },
    );
  }

  register(
    "set_runner_path",
    ADMIN_MCP_PATHS.runnerPathSet,
    "Atur Path Manual Runner",
    "Mengatur path absolut lokal untuk executable runner CLI tertentu setelah konfirmasi lokal pengguna.",
    setRunnerPathInputSchema,
    mcpRunnerPathOutputSchema,
    false,
  );
  register(
    "reset_runner_path",
    ADMIN_MCP_PATHS.runnerPathReset,
    "Reset Path Manual Runner",
    "Menghapus path manual runner CLI sehingga kembali memakai deteksi PATH sistem setelah konfirmasi lokal pengguna.",
    resetRunnerPathInputSchema,
    mcpRunnerPathOutputSchema,
    false,
  );
  register(
    "create_api_connection",
    ADMIN_MCP_PATHS.connectionCreate,
    "Tambah Koneksi API",
    "Membuat koneksi API kompatibel OpenAI baru. API key dimasukkan hanya lewat dialog kredensial lokal aplikasi dan disetujui lewat konfirmasi lokal.",
    createApiConnectionInputSchema,
    mcpConnectionOutputSchema,
    false,
  );
  register(
    "update_api_connection",
    ADMIN_MCP_PATHS.connectionUpdate,
    "Perbarui Koneksi API",
    "Memperbarui koneksi API tersimpan setelah konfirmasi lokal. Perubahan origin endpoint mewajibkan API key baru lewat dialog kredensial lokal; pada origin sama, key lama dapat dipertahankan.",
    updateApiConnectionInputSchema,
    mcpConnectionOutputSchema,
    false,
  );
  register(
    "delete_api_connection",
    ADMIN_MCP_PATHS.connectionDelete,
    "Hapus Koneksi API",
    "Menghapus koneksi API tersimpan beserta key lokalnya secara permanen setelah konfirmasi lokal pengguna.",
    deleteApiConnectionInputSchema,
    mcpDeleteConnectionOutputSchema,
    true,
  );
  register(
    "set_imagegen_enabled",
    ADMIN_MCP_PATHS.imagegenSetEnabled,
    "Atur Status Generate Gambar",
    "Mengaktifkan atau menonaktifkan tombol Generate gambar Codex setelah konfirmasi lokal pengguna.",
    setImagegenEnabledInputSchema,
    mcpImagegenStatusOutputSchema,
    false,
  );
  register(
    "set_imagegen_account",
    ADMIN_MCP_PATHS.imagegenSetAccount,
    "Pilih Akun Generate Gambar",
    "Memilih akun Codex yang dipakai Generate gambar setelah konfirmasi lokal pengguna. Akun ditambah dan login hanya lewat app.",
    setImagegenAccountInputSchema,
    mcpImagegenStatusOutputSchema,
    false,
  );
  register(
    "update_ytdlp",
    ADMIN_MCP_PATHS.ytdlpUpdate,
    "Perbarui yt-dlp",
    "Memeriksa dan memperbarui binary yt-dlp yang dikelola aplikasi dari rilis resmi GitHub setelah konfirmasi lokal pengguna.",
    emptyAdminInputSchema,
    mcpYtdlpUpdateOutputSchema,
    false,
    true,
  );
  register(
    "remove_ytdlp",
    ADMIN_MCP_PATHS.ytdlpRemove,
    "Hapus yt-dlp",
    "Menghapus binary yt-dlp yang dikelola aplikasi setelah konfirmasi lokal pengguna.",
    emptyAdminInputSchema,
    mcpYtdlpRemoveOutputSchema,
    true,
  );
  register(
    "delete_saved_character",
    ADMIN_MCP_PATHS.characterDelete,
    "Hapus Karakter Tersimpan",
    "Menghapus Karakter Tersimpan secara permanen setelah konfirmasi lokal pengguna.",
    deleteSavedCharacterInputSchema,
    mcpDeleteCharacterOutputSchema,
    true,
  );
  register(
    "delete_archived_jobs",
    ADMIN_MCP_PATHS.jobsDelete,
    "Hapus Permanen Job Arsip / Delete Archived Jobs",
    "Menghapus permanen job terpilih dari Arsip setelah konfirmasi lokal pengguna. Hasil generate job pindah ke Sampah; media yang dipakai tetap ada. Arsipkan dulu dengan archive_jobs. / Permanently deletes the selected jobs from Archive after the user confirms locally. Their generated images move to Trash; the media they used stays. Archive jobs first with archive_jobs.",
    deleteArchivedJobsInputSchema,
    mcpDeleteJobsOutputSchema,
    true,
  );
  register(
    "empty_archive",
    ADMIN_MCP_PATHS.archiveEmpty,
    "Kosongkan Arsip / Empty Archive",
    "Menghapus permanen seluruh job di Arsip setelah konfirmasi lokal pengguna. Hasil generate job pindah ke Sampah; media yang dipakai tetap ada. / Permanently deletes every job in Archive after the user confirms locally. Their generated images move to Trash; the media they used stays.",
    emptyAdminInputSchema,
    mcpDeleteJobsOutputSchema,
    true,
  );
  register(
    "delete_trash_items",
    ADMIN_MCP_PATHS.trashDelete,
    "Hapus Permanen Media Sampah",
    "Menghapus permanen media terpilih dari Sampah setelah konfirmasi lokal pengguna, kecuali media Karakter Tersimpan dan media yang sedang diproses job (D32). Job yang memakai media terhapus menampilkannya sebagai dihapus.",
    deleteTrashItemsInputSchema,
    mcpTrashDeleteOutputSchema,
    true,
  );
  register(
    "empty_trash",
    ADMIN_MCP_PATHS.trashEmpty,
    "Kosongkan Sampah",
    "Menghapus permanen seluruh media di Sampah setelah konfirmasi lokal pengguna, kecuali media Karakter Tersimpan dan media yang sedang diproses job (D32).",
    emptyAdminInputSchema,
    mcpTrashDeleteOutputSchema,
    true,
  );
}
