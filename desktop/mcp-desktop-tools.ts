import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { resolveLocale, translate, type Locale } from "../src/core/locale.ts";
import type { DesktopInfo, UpdateState, UpdateStatus } from "./ipc.ts";
import { parseVersion } from "./updater/version.ts";

export const DESKTOP_BRIDGE_OPERATIONS = [
  "get_desktop_info",
  "open_media",
  "open_log_folder",
  "get_update_status",
  "check_for_updates",
  "install_update",
  "set_update_prerelease",
] as const;

export type DesktopBridgeOperation = (typeof DESKTOP_BRIDGE_OPERATIONS)[number];

/**
 * Callback jembatan desktop yang dijalankan di luar request worker aktif.
 * Proses utama Electron bertanggung jawab atas otorisasi dan eksekusi updater.
 */
export type DesktopBridgeServices = (
  operation: DesktopBridgeOperation,
  data: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<unknown>;

export interface DesktopUpdaterLike {
  state(): UpdateState;
  check(): Promise<UpdateState>;
  install(expectedVersion?: string, signal?: AbortSignal): Promise<boolean>;
  setAllowPrerelease(value: boolean): UpdateState;
}

export type DesktopAuthorizationTarget =
  | {
      operation: "install_update";
      version: string;
      current: string;
    }
  | {
      operation: "set_update_prerelease";
      allowPrerelease: boolean;
      previousAllowPrerelease: boolean;
      current: string;
      statusState: UpdateStatus["state"];
      preparedVersion?: string;
    };

export interface DesktopAuthorizationRequest {
  operation: "install_update" | "set_update_prerelease";
  title: string;
  message: string;
  detail: string;
  target: DesktopAuthorizationTarget;
}

export interface DesktopBridgeDeps {
  getInfo(): (DesktopInfo & { version?: string; windowOpen?: boolean }) | Promise<DesktopInfo & { version?: string; windowOpen?: boolean }>;
  openMedia(uploadId: string, signal?: AbortSignal): Promise<boolean>;
  openLogFolder(signal?: AbortSignal): Promise<boolean>;
  updater: DesktopUpdaterLike;
  authorize(request: DesktopAuthorizationRequest, signal?: AbortSignal): Promise<boolean>;
  getLocale?: () => Locale;
  /**
   * Koordinator opsional untuk menguras/menghentikan backend di luar request worker aktif
   * sebelum menjalankan instalasi pembaruan dan keluar dari proses utama.
   */
  scheduleInstall?: (runInstall: () => Promise<boolean>) => Promise<boolean> | boolean;
}

// ---------- Input schemas ----------

export const validatedUploadIdSchema = z
  .string()
  .trim()
  .min(1, "uploadId media wajib diisi.")
  .max(128, "uploadId media terlalu panjang.")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "uploadId media tidak valid.")
  .refine((value) => !value.includes(".."), "uploadId media tidak valid.");

export const getDesktopInfoInputSchema = z.strictObject({});

export const openMediaInputSchema = z.strictObject({
  uploadId: validatedUploadIdSchema.describe(
    "ID media tervalidasi dari Galeri untuk dibuka di aplikasi bawaan OS.",
  ),
});

export const openLogFolderInputSchema = z.strictObject({});

export const getUpdateStatusInputSchema = z.strictObject({});

export const checkForUpdatesInputSchema = z.strictObject({});

export const installUpdateInputSchema = z.strictObject({
  version: z
    .string()
    .trim()
    .min(1, "Versi pembaruan tidak boleh kosong.")
    .refine((value) => parseVersion(value) !== null, "Format versi pembaruan tidak valid.")
    .optional()
    .describe(
      "Versi pembaruan siap pasang yang diharapkan (opsional; tetap diverifikasi terhadap state siap pasang di proses utama).",
    ),
});

export const setUpdatePrereleaseInputSchema = z.strictObject({
  allowPrerelease: z
    .boolean()
    .describe("Aktifkan (true) atau nonaktifkan (false) penerimaan pembaruan pra-rilis."),
});

// ---------- Output schemas ----------

export const mcpDesktopInfoOutputSchema = z.object({
  version: z.string().optional(),
  windowOpen: z.boolean().optional(),
  electron: z.string(),
  chromium: z.string(),
  node: z.string(),
  platform: z.string(),
  arch: z.string(),
  packaged: z.boolean(),
  dataDir: z.string(),
  logDir: z.string(),
  ffmpegDir: z.string().nullable(),
});

export const mcpOpenMediaOutputSchema = z.object({
  opened: z.boolean(),
  uploadId: z.string(),
});

export const mcpOpenLogFolderOutputSchema = z.object({
  opened: z.boolean(),
});

export const mcpUpdateStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unsupported"), reason: z.string() }),
  z.object({ state: z.literal("idle"), lastChecked: z.string().nullable() }),
  z.object({ state: z.literal("checking") }),
  z.object({ state: z.literal("downloading"), version: z.string(), percent: z.number() }),
  z.object({ state: z.literal("ready"), version: z.string() }),
  z.object({ state: z.literal("manual"), version: z.string(), downloadUrl: z.string().nullable(), reason: z.string() }),
  z.object({ state: z.literal("error"), message: z.string(), lastChecked: z.string().nullable() }),
]);

export const mcpUpdateStateOutputSchema = z.object({
  current: z.string(),
  allowPrerelease: z.boolean(),
  status: mcpUpdateStatusSchema,
});

export const mcpInstallUpdateOutputSchema = z.object({
  started: z.boolean(),
  version: z.string().optional(),
  status: mcpUpdateStatusSchema.optional(),
  message: z.string().optional(),
});

export type McpDesktopInfoView = z.infer<typeof mcpDesktopInfoOutputSchema>;
export type McpOpenMediaView = z.infer<typeof mcpOpenMediaOutputSchema>;
export type McpOpenLogFolderView = z.infer<typeof mcpOpenLogFolderOutputSchema>;
export type McpUpdateStateView = z.infer<typeof mcpUpdateStateOutputSchema>;
export type McpInstallUpdateView = z.infer<typeof mcpInstallUpdateOutputSchema>;

// ---------- Redaction, error formatting & safe projection ----------

const FS_ERROR_MESSAGES: Record<string, string> = {
  ENOENT: "File atau folder tidak ditemukan.",
  EACCES: "Izin akses ditolak.",
  EPERM: "Izin operasi ditolak.",
  EISDIR: "Path menunjuk ke folder, bukan file.",
  ENOTDIR: "Bagian dari path bukan merupakan folder.",
};

export function redactSensitiveText(text: string): string {
  return text
    .replace(/\b(authorization\s*[:=]\s*)(?:bearer\s+|basic\s+)?[^\s"',;}]+/gi, "$1[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+\b/gi, "Bearer [REDACTED]")
    .replace(
      /(["']?(?:api[_-]?key|x-api-key|access[_-]?token|auth[_-]?token|token|secret|password|passwd|credential)s?["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s"',;}&]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{6,}\b/g, "[REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, "[REDACTED]")
    .replace(/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{12,}\b/g, "[REDACTED]")
    .replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED]")
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[REDACTED]@");
}

function sanitizeDiagnosticText(text: string): string {
  return redactSensitiveText(text).replace(
    /(^|[\s"'(=])((?:\/[A-Za-z0-9._-]+){2,}|[A-Za-z]:\\[^\s"']+|\\\\[^\s"']+)/g,
    "$1[PATH]",
  );
}

export function redactValue<T>(value: T): T {
  if (typeof value === "string") return redactSensitiveText(value) as T;
  if (Array.isArray(value)) return value.map((item) => redactValue(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = redactValue(item);
    }
    return out as T;
  }
  return value;
}

function formatZodIssues(error: z.ZodError): string {
  const details = error.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path.length ? `${issue.path.join(".")}: ` : "";
      return `${path}${sanitizeDiagnosticText(issue.message)}`;
    })
    .join("; ");
  return details || "Data permintaan desktop tidak valid.";
}

function parseInput<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(formatZodIssues(parsed.error));
  }
  return parsed.data;
}

function formatToolError(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    const fsMessage = FS_ERROR_MESSAGES[code];
    if (fsMessage) return fsMessage;
  }
  if (error instanceof Error) {
    const clean = sanitizeDiagnosticText(error.message).trim();
    return clean || fallback;
  }
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function projectDesktopInfo(raw: unknown): McpDesktopInfoView {
  const record = asRecord(raw);
  if (!record) throw new Error("Informasi desktop tidak tersedia.");
  const redacted = redactValue({
    ...(record.version !== undefined ? { version: record.version } : {}),
    ...(record.windowOpen !== undefined ? { windowOpen: record.windowOpen } : {}),
    electron: record.electron,
    chromium: record.chromium,
    node: record.node,
    platform: record.platform,
    arch: record.arch,
    packaged: record.packaged,
    dataDir: record.dataDir,
    logDir: record.logDir,
    ffmpegDir: record.ffmpegDir ?? null,
  });
  return mcpDesktopInfoOutputSchema.parse(redacted);
}

type McpUpdateStatus = z.infer<typeof mcpUpdateStatusSchema>;

/** The status an agent sees: no release notes (they stay in the app). */
function sanitizeUpdateStatus(status: McpUpdateStatus): McpUpdateStatus {
  switch (status.state) {
    case "unsupported":
      return { state: "unsupported", reason: sanitizeDiagnosticText(status.reason) };
    case "idle":
      return { state: "idle", lastChecked: status.lastChecked ? redactSensitiveText(status.lastChecked) : null };
    case "checking":
      return { state: "checking" };
    case "downloading":
      return { state: "downloading", version: redactSensitiveText(status.version), percent: status.percent };
    case "ready":
      return {
        state: "ready",
        version: redactSensitiveText(status.version),
      };
    case "manual":
      return {
        state: "manual",
        version: redactSensitiveText(status.version),
        downloadUrl: status.downloadUrl ? redactSensitiveText(status.downloadUrl) : null,
        reason: sanitizeDiagnosticText(status.reason),
      };
    case "error":
      return {
        state: "error",
        message: sanitizeDiagnosticText(status.message),
        lastChecked: status.lastChecked ? redactSensitiveText(status.lastChecked) : null,
      };
  }
}

function projectUpdateState(raw: unknown): McpUpdateStateView {
  const record = asRecord(raw);
  if (!record) throw new Error("Status pembaruan desktop tidak tersedia.");
  const parsed = mcpUpdateStateOutputSchema.parse(
    redactValue({
      current: record.current,
      allowPrerelease: record.allowPrerelease,
      status: record.status,
    }),
  );
  return {
    current: parsed.current,
    allowPrerelease: parsed.allowPrerelease,
    status: sanitizeUpdateStatus(parsed.status),
  };
}

function projectOpenMedia(raw: unknown, fallbackUploadId: string): McpOpenMediaView {
  if (typeof raw === "boolean") {
    return mcpOpenMediaOutputSchema.parse({ opened: raw, uploadId: fallbackUploadId });
  }
  const record = asRecord(raw);
  if (!record) throw new Error("Media tidak dapat dibuka di aplikasi desktop.");
  return mcpOpenMediaOutputSchema.parse({
    opened: record.opened,
    uploadId: typeof record.uploadId === "string" ? record.uploadId : fallbackUploadId,
  });
}

function projectOpenLogFolder(raw: unknown): McpOpenLogFolderView {
  if (typeof raw === "boolean") {
    return mcpOpenLogFolderOutputSchema.parse({ opened: raw });
  }
  const record = asRecord(raw);
  if (!record) throw new Error("Folder log desktop tidak dapat dibuka.");
  return mcpOpenLogFolderOutputSchema.parse({ opened: record.opened });
}

function projectInstallUpdate(raw: unknown): McpInstallUpdateView {
  if (typeof raw === "boolean") {
    return mcpInstallUpdateOutputSchema.parse({ started: raw });
  }
  const record = asRecord(raw);
  if (!record) throw new Error("Pemasangan pembaruan gagal dimulai.");
  const parsed = mcpInstallUpdateOutputSchema.parse(
    redactValue({
      started: record.started,
      ...(record.version !== undefined ? { version: record.version } : {}),
      ...(record.status !== undefined ? { status: record.status } : {}),
      ...(record.message !== undefined ? { message: record.message } : {}),
    }),
  );
  return {
    ...parsed,
    ...(parsed.status !== undefined ? { status: sanitizeUpdateStatus(parsed.status) } : {}),
    ...(parsed.message !== undefined ? { message: sanitizeDiagnosticText(parsed.message) } : {}),
  };
}

function toolSuccess<T extends Record<string, unknown>>(structuredContent: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function toolError(error: unknown, fallback: string) {
  return {
    content: [{ type: "text" as const, text: formatToolError(error, fallback) }],
    isError: true as const,
  };
}

// ---------- Main-process bridge handler (Electron-agnostic, injectable) ----------

function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/, "");
}

function statusVersion(status: UpdateStatus): string | undefined {
  return "version" in status ? status.version : undefined;
}

function describeInstallNotReady(status: UpdateStatus): string {
  switch (status.state) {
    case "unsupported":
      return status.reason || "Pembaruan otomatis tidak didukung pada mode ini.";
    case "idle":
      return "Belum ada pembaruan siap pasang. Periksa pembaruan terlebih dahulu.";
    case "checking":
      return "Sedang memeriksa pembaruan. Tunggu hingga selesai.";
    case "downloading":
      return `Pembaruan versi ${status.version} masih diunduh (${status.percent}%).`;
    case "manual":
      return `Pembaruan versi ${status.version} harus diunduh dan dipasang secara manual.`;
    case "error":
      return status.message || "Pemeriksaan pembaruan sebelumnya gagal.";
    case "ready":
      return "Pembaruan siap dipasang.";
  }
}

/**
 * Membuat handler operasi desktop sisi proses utama yang memvalidasi input,
 * menegakkan otorisasi lokal dengan pengikatan ke versi/status siap pasang,
 * dan memakai `UpdaterController` yang ada.
 */
export function createDesktopBridgeHandler(deps: DesktopBridgeDeps): DesktopBridgeServices {
  let authorizingUpdateMutation = false;

  async function withMutationGuard<T>(fn: () => Promise<T>): Promise<T> {
    if (authorizingUpdateMutation) {
      throw new Error("Permintaan pembaruan lain sedang menunggu konfirmasi lokal.");
    }
    authorizingUpdateMutation = true;
    try {
      return await fn();
    } finally {
      authorizingUpdateMutation = false;
    }
  }

  return async (operation, data, signal) => {
    signal?.throwIfAborted();

    switch (operation) {
      case "get_desktop_info": {
        parseInput(getDesktopInfoInputSchema, data);
        return projectDesktopInfo(await deps.getInfo());
      }

      case "open_media": {
        const { uploadId } = parseInput(openMediaInputSchema, data);
        const opened = await deps.openMedia(uploadId, signal);
        return projectOpenMedia({ opened, uploadId }, uploadId);
      }

      case "open_log_folder": {
        parseInput(openLogFolderInputSchema, data);
        const opened = await deps.openLogFolder(signal);
        return projectOpenLogFolder({ opened });
      }

      case "get_update_status": {
        parseInput(getUpdateStatusInputSchema, data);
        return projectUpdateState(deps.updater.state());
      }

      case "check_for_updates": {
        parseInput(checkForUpdatesInputSchema, data);
        return projectUpdateState(await deps.updater.check());
      }

      case "install_update": {
        const { version } = parseInput(installUpdateInputSchema, data);
        return withMutationGuard(async () => {
          const initial = deps.updater.state();
          if (initial.status.state !== "ready") {
            throw new Error(describeInstallNotReady(initial.status));
          }
          const preparedVersion = initial.status.version;
          const currentVersion = initial.current;

          if (version !== undefined && normalizeVersion(version) !== normalizeVersion(preparedVersion)) {
            throw new Error(
              `Versi yang diminta (${version}) tidak cocok dengan versi siap pasang (${preparedVersion}).`,
            );
          }

          const locale = resolveLocale(deps.getLocale?.());
          const approved = await deps.authorize(
            {
              operation: "install_update",
              title: translate(locale, "Pasang Pembaruan Aplikasi", "Install App Update"),
              message: translate(
                locale,
                `Pasang Character Prompt Studio versi ${preparedVersion} sekarang?`,
                `Install Character Prompt Studio version ${preparedVersion} now?`,
              ),
              detail: translate(
                locale,
                `Versi saat ini: ${currentVersion}. Aplikasi akan menghentikan backend lokal sementara lalu memulai ulang.`,
                `Current version: ${currentVersion}. The app will temporarily stop the local backend and restart.`,
              ),
              target: {
                operation: "install_update",
                version: preparedVersion,
                current: currentVersion,
              },
            },
            signal,
          );
          if (approved !== true) {
            throw new Error("Pemasangan pembaruan dibatalkan karena tidak disetujui pengguna.");
          }
          signal?.throwIfAborted();

          const confirmedState = deps.updater.state();
          if (
            confirmedState.status.state !== "ready" ||
            confirmedState.status.version !== preparedVersion ||
            confirmedState.current !== currentVersion ||
            confirmedState.allowPrerelease !== initial.allowPrerelease
          ) {
            throw new Error("Status atau versi pembaruan berubah selama konfirmasi; pemasangan dibatalkan.");
          }

          const runVerifiedInstall = async () => {
            const latest = deps.updater.state();
            if (
              latest.status.state !== "ready" ||
              latest.status.version !== preparedVersion ||
              latest.current !== currentVersion ||
              latest.allowPrerelease !== initial.allowPrerelease ||
              signal?.aborted
            ) {
              return false;
            }
            return await deps.updater.install(preparedVersion, signal);
          };

          const started = deps.scheduleInstall
            ? await Promise.resolve(deps.scheduleInstall(runVerifiedInstall))
            : await runVerifiedInstall();

          if (!started) {
            throw new Error("Pembaruan gagal dimulai. Periksa status pembaruan lalu coba lagi.");
          }

          return projectInstallUpdate({
            started: true,
            version: preparedVersion,
            status: deps.updater.state().status,
            message: `Pemasangan pembaruan versi ${preparedVersion} dimulai.`,
          });
        });
      }

      case "set_update_prerelease": {
        const { allowPrerelease } = parseInput(setUpdatePrereleaseInputSchema, data);
        return withMutationGuard(async () => {
          const initial = deps.updater.state();
          if (initial.status.state === "unsupported") {
            throw new Error(initial.status.reason || "Pengaturan pembaruan tidak tersedia pada mode ini.");
          }
          const initialStatusState = initial.status.state;
          const initialPreparedVersion = statusVersion(initial.status);
          const initialAllowPrerelease = initial.allowPrerelease;
          const currentVersion = initial.current;

          const locale = resolveLocale(deps.getLocale?.());
          const approved = await deps.authorize(
            {
              operation: "set_update_prerelease",
              title: translate(locale, "Ubah Kanal Pembaruan Pra-rilis", "Change Pre-release Update Channel"),
              message: allowPrerelease
                ? translate(
                    locale,
                    "Aktifkan pembaruan pra-rilis untuk Character Prompt Studio?",
                    "Enable pre-release updates for Character Prompt Studio?",
                  )
                : translate(
                    locale,
                    "Nonaktifkan pembaruan pra-rilis untuk Character Prompt Studio?",
                    "Disable pre-release updates for Character Prompt Studio?",
                  ),
              detail: translate(
                locale,
                `Versi saat ini: ${currentVersion}. Status saat ini: ${initialStatusState}.`,
                `Current version: ${currentVersion}. Current status: ${initialStatusState}.`,
              ),
              target: {
                operation: "set_update_prerelease",
                allowPrerelease,
                previousAllowPrerelease: initialAllowPrerelease,
                current: currentVersion,
                statusState: initialStatusState,
                ...(initialPreparedVersion !== undefined ? { preparedVersion: initialPreparedVersion } : {}),
              },
            },
            signal,
          );
          if (approved !== true) {
            throw new Error("Perubahan pengaturan pra-rilis dibatalkan karena tidak disetujui pengguna.");
          }
          signal?.throwIfAborted();

          const confirmedState = deps.updater.state();
          if (
            confirmedState.status.state === "unsupported" ||
            confirmedState.current !== currentVersion ||
            confirmedState.allowPrerelease !== initialAllowPrerelease ||
            confirmedState.status.state !== initialStatusState ||
            statusVersion(confirmedState.status) !== initialPreparedVersion
          ) {
            throw new Error("Status pembaruan berubah selama konfirmasi; perubahan pra-rilis dibatalkan.");
          }

          return projectUpdateState(deps.updater.setAllowPrerelease(allowPrerelease));
        });
      }
    }
  };
}

// ---------- Public MCP tool registration ----------

/**
 * Mendaftarkan tool MCP tahap 4 untuk jembatan aplikasi desktop Prompt Studio
 * (informasi runtime, buka media/log di OS, dan kontrol pembaruan aplikasi).
 */
export function registerDesktopTools(server: McpServer, services: DesktopBridgeServices): void {
  const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const action = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool(
    "get_desktop_info",
    {
      title: "Info Aplikasi Desktop",
      description:
        "Mengambil informasi versi runtime dan direktori aplikasi desktop Prompt Studio tanpa isi log atau kredensial.",
      inputSchema: getDesktopInfoInputSchema,
      outputSchema: mcpDesktopInfoOutputSchema,
      annotations: read,
    },
    async (args, context) => {
      try {
        parseInput(getDesktopInfoInputSchema, args);
        const raw = await services("get_desktop_info", {}, context.mcpReq.signal);
        return toolSuccess(projectDesktopInfo(raw));
      } catch (error) {
        return toolError(error, "Informasi desktop tidak dapat diambil.");
      }
    },
  );

  server.registerTool(
    "open_media",
    {
      title: "Buka Media di Aplikasi OS",
      description:
        "Membuka satu media Galeri di aplikasi penampil bawaan OS berdasarkan uploadId tervalidasi.",
      inputSchema: openMediaInputSchema,
      outputSchema: mcpOpenMediaOutputSchema,
      annotations: action,
    },
    async (args, context) => {
      try {
        const { uploadId } = parseInput(openMediaInputSchema, args);
        const raw = await services("open_media", { uploadId }, context.mcpReq.signal);
        return toolSuccess(projectOpenMedia(raw, uploadId));
      } catch (error) {
        return toolError(error, "Media gagal dibuka di aplikasi desktop.");
      }
    },
  );

  server.registerTool(
    "open_log_folder",
    {
      title: "Buka Folder Log Desktop",
      description:
        "Membuka folder log aplikasi desktop di pengelola file OS tanpa membaca atau mengembalikan isi log.",
      inputSchema: openLogFolderInputSchema,
      outputSchema: mcpOpenLogFolderOutputSchema,
      annotations: action,
    },
    async (args, context) => {
      try {
        parseInput(openLogFolderInputSchema, args);
        const raw = await services("open_log_folder", {}, context.mcpReq.signal);
        return toolSuccess(projectOpenLogFolder(raw));
      } catch (error) {
        return toolError(error, "Folder log desktop gagal dibuka.");
      }
    },
  );

  server.registerTool(
    "get_update_status",
    {
      title: "Cek Status Pembaruan Desktop",
      description:
        "Membaca status pembaruan aplikasi desktop terkini (idle, checking, downloading, ready, manual, unsupported, atau error).",
      inputSchema: getUpdateStatusInputSchema,
      outputSchema: mcpUpdateStateOutputSchema,
      annotations: read,
    },
    async (args, context) => {
      try {
        parseInput(getUpdateStatusInputSchema, args);
        const raw = await services("get_update_status", {}, context.mcpReq.signal);
        return toolSuccess(projectUpdateState(raw));
      } catch (error) {
        return toolError(error, "Status pembaruan desktop tidak dapat diambil.");
      }
    },
  );

  server.registerTool(
    "check_for_updates",
    {
      title: "Periksa Pembaruan Desktop",
      description:
        "Memeriksa rilis bertanda tangan terbaru melalui updater aplikasi desktop dan mengembalikan status pembaruan terkini.",
      inputSchema: checkForUpdatesInputSchema,
      outputSchema: mcpUpdateStateOutputSchema,
      annotations: { ...action, openWorldHint: true },
    },
    async (args, context) => {
      try {
        parseInput(checkForUpdatesInputSchema, args);
        const raw = await services("check_for_updates", {}, context.mcpReq.signal);
        return toolSuccess(projectUpdateState(raw));
      } catch (error) {
        return toolError(error, "Pemeriksaan pembaruan desktop gagal.");
      }
    },
  );

  server.registerTool(
    "install_update",
    {
      title: "Pasang Pembaruan Desktop",
      description:
        "Memasang pembaruan aplikasi desktop yang sudah berstatus siap pasang setelah konfirmasi pengguna di proses utama.",
      inputSchema: installUpdateInputSchema,
      outputSchema: mcpInstallUpdateOutputSchema,
      annotations: { ...action, idempotentHint: false },
    },
    async (args, context) => {
      try {
        const parsed = parseInput(installUpdateInputSchema, args);
        const payload = parsed.version !== undefined ? { version: parsed.version } : {};
        const raw = await services("install_update", payload, context.mcpReq.signal);
        return toolSuccess(projectInstallUpdate(raw));
      } catch (error) {
        return toolError(error, "Pemasangan pembaruan desktop gagal.");
      }
    },
  );

  server.registerTool(
    "set_update_prerelease",
    {
      title: "Atur Pembaruan Pra-rilis",
      description:
        "Mengaktifkan atau menonaktifkan penerimaan pembaruan pra-rilis setelah konfirmasi pengguna di proses utama.",
      inputSchema: setUpdatePrereleaseInputSchema,
      outputSchema: mcpUpdateStateOutputSchema,
      annotations: action,
    },
    async (args, context) => {
      try {
        const { allowPrerelease } = parseInput(setUpdatePrereleaseInputSchema, args);
        const raw = await services("set_update_prerelease", { allowPrerelease }, context.mcpReq.signal);
        return toolSuccess(projectUpdateState(raw));
      } catch (error) {
        return toolError(error, "Pengaturan pembaruan pra-rilis gagal diubah.");
      }
    },
  );
}
