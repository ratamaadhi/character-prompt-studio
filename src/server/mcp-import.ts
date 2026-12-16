import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { basename, join, posix, win32 } from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { DEFAULT_LOCALE, resolveLocale, translate, type Locale } from "../core/locale.ts";
import { MediaError } from "../core/media/errors.ts";
import { probeVideo } from "../core/media/frames.ts";
import { cleanImportUrl } from "../core/media/import-stem.ts";
import { sniffMedia, sniffMediaBytes, type ImportItem } from "../core/media/url-import.ts";
import type { Upload } from "./contract.ts";
import {
  isAbsoluteLocalPath,
  mcpUploadOutputSchema,
  projectUpload,
} from "./mcp-operations.ts";
import { withMediaLocale } from "./media-text.server.ts";
import type { Service } from "./service.server.ts";
import { isHosted, validateSelectionSeconds } from "./url-import.server.ts";

export interface McpConfirmOptions {
  title: string;
  message: string;
  detail?: string;
}

export interface McpSelectMediaInput {
  source: string;
  output: string;
  kind: "frame" | "clip";
  seconds: number;
  signal?: AbortSignal;
}

export interface McpImportServices {
  signal?: AbortSignal;
  confirm(options: McpConfirmOptions, signal?: AbortSignal): Promise<boolean>;
  selectMedia(input: McpSelectMediaInput): Promise<number | void>;
}

export type McpCall = <T>(path: string, data: FormData | object, signal?: AbortSignal) => Promise<T>;

export const IMPORT_MCP_PATHS = {
  start: "/import/start",
  progress: "/import/progress",
  thumbnail: "/import/thumbnail",
  download: "/import/download",
  finish: "/import/finish",
  cancel: "/import/cancel",
  localInspect: "/import/local-inspect",
  localSelect: "/import/local-select",
} as const;

const SESSION_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const nonEmptyString = (message: string) => z.string().trim().min(1, message);
const sessionIdSchema = z
  .string()
  .trim()
  .regex(SESSION_ID_REGEX, "Format sessionId harus berupa UUID v4 huruf kecil.");
const itemIndexSchema = z.number().int().min(1, "Indeks item minimal 1.");
const absoluteFilePathSchema = nonEmptyString("Path file lokal absolut wajib diisi.").refine(
  isAbsoluteLocalPath,
  "Path file harus berupa path absolut lokal.",
);

// ---------- Tool input & output schemas ----------

export const startUrlImportInputSchema = z.strictObject({
  url: nonEmptyString("URL postingan wajib diisi.").describe("URL postingan http atau https yang akan diimpor."),
  sessionId: sessionIdSchema
    .optional()
    .describe("ID sesi opsional (UUID); isi jika ingin bisa membatalkan sebelum inspeksi selesai."),
});

export const sessionIdInputSchema = z.strictObject({
  sessionId: sessionIdSchema.describe("ID sesi impor URL."),
});

export const itemIndexInputSchema = z.strictObject({
  sessionId: sessionIdSchema.describe("ID sesi impor URL."),
  index: itemIndexSchema.describe("Nomor urut item media dari hasil inspeksi (mulai dari 1)."),
});

export const downloadUrlImportInputSchema = z.strictObject({
  sessionId: sessionIdSchema.describe("ID sesi impor URL."),
  index: itemIndexSchema.describe("Nomor urut item yang dipilih pengguna untuk diunduh."),
  targetKind: z
    .enum(["image", "video"])
    .optional()
    .describe("Jenis slot tujuan (image atau video) untuk memvalidasi item sebelum diunduh."),
});

export const mediaSelectionSchema = z.strictObject({
  kind: z.enum(["frame", "clip"]).describe("frame untuk mengambil 1 gambar JPEG; clip untuk potongan video 15 detik H.264."),
  seconds: z
    .number()
    .finite("Waktu pilihan harus berupa angka yang valid.")
    .min(0, "Waktu pilihan tidak boleh negatif.")
    .describe("Detik eksplisit yang dipilih pengguna (titik mulai potongan atau timestamp frame)."),
});

export const finishUrlImportInputSchema = z.strictObject({
  sessionId: sessionIdSchema.describe("ID sesi impor URL."),
  index: itemIndexSchema.describe("Nomor urut item yang sudah diunduh."),
  selection: mediaSelectionSchema
    .optional()
    .describe("Wajib diisi jika memilih frame dari video atau memotong video >15 detik menjadi klip 15 detik."),
});

export const inspectLocalVideoInputSchema = z.strictObject({
  filePath: absoluteFilePathSchema.describe("Path absolut lokal ke file video MP4 atau MOV."),
});

export const selectLocalVideoInputSchema = z.strictObject({
  filePath: absoluteFilePathSchema.describe("Path absolut lokal ke file video MP4 atau MOV."),
  kind: z.enum(["frame", "clip"]).describe("frame untuk mengambil 1 gambar JPEG; clip untuk memotong klip 15 detik H.264."),
  seconds: z
    .number()
    .finite("Waktu pilihan harus berupa angka yang valid.")
    .min(0, "Waktu pilihan tidak boleh negatif.")
    .describe("Detik eksplisit yang dipilih pengguna (titik mulai potongan atau timestamp frame)."),
});

export const mcpImportItemSchema = z.object({
  index: z.number().int().min(1),
  id: z.string(),
  kind: z.enum(["video", "image"]),
  durationSeconds: z.number().optional(),
  filesizeBytes: z.number().optional(),
  hasThumbnail: z.boolean(),
});

export const mcpStartUrlImportOutputSchema = z.object({
  sessionId: z.string(),
  url: z.string(),
  items: z.array(mcpImportItemSchema),
});

export const mcpUrlImportProgressOutputSchema = z.object({
  percent: z.number(),
  downloading: z.boolean(),
});

export const mcpUrlImportThumbnailOutputSchema = z.object({
  sessionId: z.string(),
  index: z.number().int().min(1),
  mimeType: z.string(),
});

export const mcpDownloadUrlImportOutputSchema = z.object({
  sessionId: z.string(),
  index: z.number().int().min(1),
  kind: z.enum(["image", "video"]),
  mimeType: z.string(),
  durationSeconds: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  needsClipForVideoSlot: z.boolean(),
});

export const mcpCancelUrlImportOutputSchema = z.object({
  sessionId: z.string(),
  cancelled: z.boolean(),
});

export const mcpInspectLocalVideoOutputSchema = z.object({
  kind: z.literal("video"),
  mimeType: z.string(),
  durationSeconds: z.number(),
  width: z.number(),
  height: z.number(),
  exceedsClipLimit: z.boolean(),
});

export type McpImportItemView = z.infer<typeof mcpImportItemSchema>;

export function projectImportItem(item: ImportItem): McpImportItemView {
  return mcpImportItemSchema.parse({
    index: item.index,
    id: item.id,
    kind: item.kind,
    ...(item.durationSeconds !== undefined ? { durationSeconds: item.durationSeconds } : {}),
    ...(item.filesizeBytes !== undefined ? { filesizeBytes: item.filesizeBytes } : {}),
    hasThumbnail: Boolean(item.thumbnailUrl),
  });
}

// ---------- Error formatting (matches mcp-tools.ts conventions) ----------

const FS_ERROR_MESSAGES: Record<string, [string, string]> = {
  ENOENT: ["File tidak ditemukan.", "File not found."],
  EACCES: ["Izin akses file ditolak.", "Permission to access the file was denied."],
  EPERM: ["Izin operasi file ditolak.", "Permission to perform the file operation was denied."],
  EISDIR: ["Path menunjuk ke folder, bukan file.", "The path points to a folder instead of a file."],
  ENOTDIR: ["Bagian dari path bukan merupakan folder.", "Part of the path is not a folder."],
};

function redactSensitiveText(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+\b/gi, "Bearer [REDACTED]")
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[REDACTED]@");
}

function formatToolError(error: unknown, fallback: string, locale: Locale): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    const fsMessage = FS_ERROR_MESSAGES[code];
    if (fsMessage) return translate(locale, ...fsMessage);
  }
  if (error instanceof Error) {
    const clean = redactSensitiveText(error.message).trim();
    return clean || fallback;
  }
  return fallback;
}

function toolSuccess<T extends Record<string, unknown>>(structuredContent: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function toolError(error: unknown, fallback: string, locale: Locale = DEFAULT_LOCALE) {
  return {
    content: [{ type: "text" as const, text: formatToolError(error, fallback, locale) }],
    isError: true as const,
  };
}

function isLocalAbsolutePath(filePath: string, platform: NodeJS.Platform = process.platform): boolean {
  const absolute = platform === "win32" ? win32.isAbsolute(filePath) : posix.isAbsolute(filePath);
  return absolute && !(platform === "win32" && /^[/\\]{2}/.test(filePath));
}

function assertLocalFilePath(filePath: string, locale: Locale): void {
  if (!isLocalAbsolutePath(filePath)) {
    throw new Error(
      translate(
        locale,
        "Gunakan path absolut ke file di komputer ini.",
        "Use an absolute path to a file on this computer.",
      ),
    );
  }
}

export interface ImportMcpOptions {
  getLocale?: () => Promise<Locale> | Locale;
}

async function resolveImportLocale(options?: ImportMcpOptions): Promise<Locale> {
  try {
    return resolveLocale(await options?.getLocale?.());
  } catch {
    return DEFAULT_LOCALE;
  }
}

// ---------- MCP tool registration ----------

/**
 * Mendaftarkan tool MCP tahap 3 untuk impor media dari URL dan pemilihan media video lokal (D23).
 */
export function registerImportTools(server: McpServer, call: McpCall, options?: ImportMcpOptions): void {
  server.registerTool(
    "start_url_import",
    {
      title: "Mulai Impor URL",
      description:
        "Memulai sesi impor media dari URL postingan (membuang parameter pelacak, meminta izin pemasangan yt-dlp jika belum terpasang, lalu mengembalikan daftar item untuk dipilih pengguna).",
      inputSchema: startUrlImportInputSchema,
      outputSchema: mcpStartUrlImportOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ url, sessionId }, extra) => {
      try {
        const result = await call<z.infer<typeof mcpStartUrlImportOutputSchema>>(
          IMPORT_MCP_PATHS.start,
          { url, sessionId: sessionId ?? randomUUID() },
          extra.mcpReq.signal,
        );
        return toolSuccess(mcpStartUrlImportOutputSchema.parse(result));
      } catch (error) {
        const locale = await resolveImportLocale(options);
        return toolError(
          error,
          translate(locale, "Sesi impor URL gagal dimulai.", "Could not start the URL import session."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "get_url_import_progress",
    {
      title: "Cek Progres Impor URL",
      description: "Membaca persentase progres unduhan dari sesi impor URL yang sedang aktif.",
      inputSchema: sessionIdInputSchema,
      outputSchema: mcpUrlImportProgressOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ sessionId }, extra) => {
      try {
        const progress = await call<z.infer<typeof mcpUrlImportProgressOutputSchema>>(
          IMPORT_MCP_PATHS.progress,
          { sessionId },
          extra.mcpReq.signal,
        );
        return toolSuccess(mcpUrlImportProgressOutputSchema.parse(progress));
      } catch (error) {
        const locale = await resolveImportLocale(options);
        return toolError(
          error,
          translate(locale, "Progres impor URL gagal dibaca.", "Could not read URL import progress."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "get_url_import_thumbnail",
    {
      title: "Ambil Thumbnail Item Impor",
      description:
        "Mengambil gambar pratinjau item pada sesi impor URL (berguna saat postingan berisi carousel agar pengguna dapat memilih item).",
      inputSchema: itemIndexInputSchema,
      outputSchema: mcpUrlImportThumbnailOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ sessionId, index }, extra) => {
      try {
        const thumb = await call<{ sessionId: string; index: number; mimeType: string; base64: string }>(
          IMPORT_MCP_PATHS.thumbnail,
          { sessionId, index },
          extra.mcpReq.signal,
        );
        const structuredContent = mcpUrlImportThumbnailOutputSchema.parse({
          sessionId: thumb.sessionId,
          index: thumb.index,
          mimeType: thumb.mimeType,
        });
        return {
          content: [
            { type: "image" as const, data: thumb.base64, mimeType: thumb.mimeType },
            { type: "text" as const, text: JSON.stringify(structuredContent) },
          ],
          structuredContent,
        };
      } catch (error) {
        const locale = await resolveImportLocale(options);
        return toolError(
          error,
          translate(locale, "Thumbnail item impor gagal dimuat.", "Could not load the import item thumbnail."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "download_url_import_item",
    {
      title: "Unduh Item Impor URL",
      description:
        "Mengunduh item terpilih dari sesi impor URL ke penyimpanan sementara dan mengembalikan metadata (termasuk durasi video untuk menentukan perlunya potongan 15 detik atau pilihan frame).",
      inputSchema: downloadUrlImportInputSchema,
      outputSchema: mcpDownloadUrlImportOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ sessionId, index, targetKind }, extra) => {
      try {
        const downloaded = await call<z.infer<typeof mcpDownloadUrlImportOutputSchema>>(
          IMPORT_MCP_PATHS.download,
          {
            sessionId,
            index,
            ...(targetKind !== undefined ? { targetKind } : {}),
          },
          extra.mcpReq.signal,
        );
        return toolSuccess(mcpDownloadUrlImportOutputSchema.parse(downloaded));
      } catch (error) {
        const locale = await resolveImportLocale(options);
        return toolError(
          error,
          translate(locale, "Media impor URL gagal diunduh.", "Could not download the URL import item."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "finish_url_import",
    {
      title: "Selesaikan Impor URL",
      description:
        "Menyimpan item yang telah diunduh ke Galeri (beserta metadata URL asal) dan membersihkan file sementara sesi. Untuk potongan video >15 detik atau pengambilan frame dari video, sertakan selection dengan timestamp eksplisit pilihan pengguna.",
      inputSchema: finishUrlImportInputSchema,
      outputSchema: mcpUploadOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ sessionId, index, selection }, extra) => {
      try {
        const upload = await call<Upload>(
          IMPORT_MCP_PATHS.finish,
          {
            sessionId,
            index,
            ...(selection !== undefined ? { selection } : {}),
          },
          extra.mcpReq.signal,
        );
        return toolSuccess(projectUpload(upload));
      } catch (error) {
        const locale = await resolveImportLocale(options);
        return toolError(
          error,
          translate(locale, "Impor URL gagal diselesaikan.", "Could not finish the URL import."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "cancel_url_import",
    {
      title: "Batalkan Impor URL",
      description: "Membatalkan sesi impor URL yang aktif dan menghapus semua file sementara sesi tersebut.",
      inputSchema: sessionIdInputSchema,
      outputSchema: mcpCancelUrlImportOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ sessionId }, extra) => {
      try {
        const result = await call<z.infer<typeof mcpCancelUrlImportOutputSchema>>(
          IMPORT_MCP_PATHS.cancel,
          { sessionId },
          extra.mcpReq.signal,
        );
        return toolSuccess(mcpCancelUrlImportOutputSchema.parse(result));
      } catch (error) {
        const locale = await resolveImportLocale(options);
        return toolError(
          error,
          translate(locale, "Sesi impor URL gagal dibatalkan.", "Could not cancel the URL import session."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "inspect_local_video",
    {
      title: "Periksa Video Lokal",
      description:
        "Memeriksa durasi dan dimensi file video lokal (MP4/MOV) sebelum meminta pilihan titik mulai potongan 15 detik atau waktu frame dari pengguna.",
      inputSchema: inspectLocalVideoInputSchema,
      outputSchema: mcpInspectLocalVideoOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ filePath }, extra) => {
      const locale = await resolveImportLocale(options);
      try {
        assertLocalFilePath(filePath, locale);
        const result = await call<z.infer<typeof mcpInspectLocalVideoOutputSchema>>(
          IMPORT_MCP_PATHS.localInspect,
          { filePath },
          extra.mcpReq.signal,
        );
        return toolSuccess(mcpInspectLocalVideoOutputSchema.parse(result));
      } catch (error) {
        return toolError(
          error,
          translate(locale, "Metadata video lokal gagal dibaca.", "Could not read local video metadata."),
          locale,
        );
      }
    },
  );

  server.registerTool(
    "select_local_video",
    {
      title: "Pilih Frame atau Potongan Video Lokal",
      description:
        "Mengambil satu frame JPEG (untuk slot gambar) atau memotong klip 15 detik H.264 tanpa audio (untuk video >15 detik) dari file video lokal menggunakan timestamp eksplisit pilihan pengguna, lalu menyimpannya ke Galeri.",
      inputSchema: selectLocalVideoInputSchema,
      outputSchema: mcpUploadOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ filePath, kind, seconds }, extra) => {
      const locale = await resolveImportLocale(options);
      try {
        assertLocalFilePath(filePath, locale);
        const upload = await call<Upload>(
          IMPORT_MCP_PATHS.localSelect,
          {
            filePath,
            kind,
            seconds,
          },
          extra.mcpReq.signal,
        );
        return toolSuccess(projectUpload(upload));
      } catch (error) {
        return toolError(
          error,
          translate(
            locale,
            "Pemilihan frame atau potongan video lokal gagal diproses.",
            "Could not process the local video frame or clip selection.",
          ),
          locale,
        );
      }
    },
  );
}

// ---------- Backend MCP handler ----------

const pendingStartsByService = new WeakMap<Service, Map<string, AbortController>>();

function pendingStartsFor(studio: Service): Map<string, AbortController> {
  let map = pendingStartsByService.get(studio);
  if (!map) {
    map = new Map();
    pendingStartsByService.set(studio, map);
  }
  return map;
}

function parseInput<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Input permintaan impor tidak valid.");
  }
  return parsed.data;
}

/**
 * Menangani endpoint internal MCP (`/import/*`) untuk impor URL dan pemilihan media video lokal (D23).
 * Mengembalikan objek JSON yang siap diserialisasi `Response.json(...)`, atau melempar Error bila path tidak dikenal.
 */
export async function handleImportMcp(
  studio: Service,
  path: string,
  data: unknown,
  services: McpImportServices,
): Promise<unknown> {
  const pendingStarts = pendingStartsFor(studio);
  const requestSignal = services.signal;

  return withMediaLocale(async () => {
    switch (path) {
      case IMPORT_MCP_PATHS.start: {
        if (isHosted()) throw new Error(studio.db.uiText("Impor URL tidak tersedia dalam mode hosted.", "URL import is unavailable in hosted mode."));
        const input = parseInput(startUrlImportInputSchema, data);
        const cleanUrl = cleanImportUrl(input.url);
        if (!cleanUrl) throw new Error(studio.db.uiText("Masukkan URL http atau https yang valid.", "Enter a valid HTTP or HTTPS URL."));
        const sessionId = input.sessionId ?? randomUUID();
        if (pendingStarts.has(sessionId) || studio.urlImport.hasSession(sessionId)) {
          throw new Error(studio.db.uiText("Sesi impor tidak valid.", "The import session is invalid."));
        }

        const startController = new AbortController();
        const combinedSignal = requestSignal
          ? AbortSignal.any([startController.signal, requestSignal])
          : startController.signal;
        pendingStarts.set(sessionId, startController);
        try {
          combinedSignal.throwIfAborted();
          let result = await studio.urlImport.start(cleanUrl, sessionId);
          combinedSignal.throwIfAborted();
          if (result.needsInstall) {
            const approved = await services.confirm(
              {
                title: studio.db.uiText("Pasang yt-dlp", "Install yt-dlp"),
                message: studio.db.uiText("Impor dari URL butuh yt-dlp (~40 MB) dari GitHub resmi. Unduh sekarang?", "URL import needs yt-dlp (about 40 MB) from its official GitHub release. Download it now?"),
                detail: `URL: ${cleanUrl}`,
              },
              combinedSignal,
            );
            combinedSignal.throwIfAborted();
            if (!approved) {
              throw new Error(studio.db.uiText("Pemasangan yt-dlp dibatalkan oleh pengguna.", "yt-dlp installation was cancelled by the user."));
            }
            await studio.urlImport.install();
            combinedSignal.throwIfAborted();
            result = await studio.urlImport.start(cleanUrl, sessionId);
            combinedSignal.throwIfAborted();
            if (result.needsInstall) {
              throw new Error(studio.db.uiText("yt-dlp belum terpasang.", "yt-dlp is not installed."));
            }
          }
          return {
            sessionId,
            url: cleanUrl,
            items: result.items.map(projectImportItem),
          };
        } catch (error) {
          if (combinedSignal.aborted) {
            if (studio.urlImport.hasSession(sessionId)) {
              await studio.urlImport.cancel(sessionId).catch(() => {});
            }
            throw new Error(studio.db.uiText("Impor dibatalkan.", "The import was cancelled."));
          }
          throw error;
        } finally {
          pendingStarts.delete(sessionId);
        }
      }

      case IMPORT_MCP_PATHS.progress: {
        const { sessionId } = parseInput(sessionIdInputSchema, data);
        return studio.urlImport.progress(sessionId);
      }

      case IMPORT_MCP_PATHS.thumbnail: {
        const { sessionId, index } = parseInput(itemIndexInputSchema, data);
        const thumb = await studio.urlImport.thumbnail(sessionId, index);
        return { sessionId, index, ...thumb };
      }

      case IMPORT_MCP_PATHS.download: {
        const { sessionId, index, targetKind } = parseInput(downloadUrlImportInputSchema, data);
        if (targetKind === "video") {
          const item = studio.urlImport.itemInfo(sessionId, index);
          if (item.kind !== "video") throw new Error(studio.db.uiText("Item ini bukan video.", "This item is not a video."));
        }
        const downloaded = await studio.urlImport.download(sessionId, index);
        const needsClipForVideoSlot =
          downloaded.kind === "video" &&
          typeof downloaded.durationSeconds === "number" &&
          downloaded.durationSeconds > 15;
        return {
          sessionId,
          index,
          ...downloaded,
          needsClipForVideoSlot,
        };
      }

      case IMPORT_MCP_PATHS.finish: {
        const { sessionId, index, selection } = parseInput(finishUrlImportInputSchema, data);
        if (!selection) {
          return await studio.urlImport.finish(sessionId, index);
        }
        const selectMedia: McpImportServices["selectMedia"] = (input) => {
          const signal =
            requestSignal && input.signal
              ? AbortSignal.any([requestSignal, input.signal])
              : requestSignal ?? input.signal;
          return services.selectMedia({ ...input, ...(signal ? { signal } : {}) });
        };
        return await studio.urlImport.finishSelection(sessionId, index, {
          kind: selection.kind,
          seconds: selection.seconds,
          selectMedia,
        });
      }

      case IMPORT_MCP_PATHS.cancel: {
        const { sessionId } = parseInput(sessionIdInputSchema, data);
        const pending = pendingStarts.get(sessionId);
        if (pending) pending.abort(new Error(studio.db.uiText("Impor dibatalkan.", "The import was cancelled.")));
        if (studio.urlImport.hasSession(sessionId)) {
          await studio.urlImport.cancel(sessionId);
          return { sessionId, cancelled: true };
        }
        if (pending) {
          return { sessionId, cancelled: true };
        }
        throw new Error(studio.db.uiText("Sesi impor tidak ditemukan.", "Import session not found."));
      }

      case IMPORT_MCP_PATHS.localInspect: {
        const { filePath } = parseInput(inspectLocalVideoInputSchema, data);
        assertLocalFilePath(filePath, studio.db.appLocale());
        const info = await stat(filePath);
        if (!info.isFile()) {
          if (info.isDirectory()) throw Object.assign(new Error("Expected a file."), { code: "EISDIR" });
          throw new Error(studio.db.uiText("Path bukan merupakan file biasa.", "The path is not a regular file."));
        }
        const mimeType = await sniffMedia(filePath);
        if (!mimeType.startsWith("video/")) {
          throw new Error(studio.db.uiText("File harus berupa video MP4 atau MOV.", "Choose an MP4 or MOV video file."));
        }
        const probe = await probeVideo(filePath);
        return {
          kind: "video" as const,
          mimeType,
          durationSeconds: probe.duration,
          width: probe.width,
          height: probe.height,
          exceedsClipLimit: probe.duration > 15,
        };
      }

      case IMPORT_MCP_PATHS.localSelect: {
        const { filePath, kind, seconds } = parseInput(selectLocalVideoInputSchema, data);
        assertLocalFilePath(filePath, studio.db.appLocale());
        const info = await stat(filePath);
        if (!info.isFile()) {
          if (info.isDirectory()) throw Object.assign(new Error("Expected a file."), { code: "EISDIR" });
          throw new Error(studio.db.uiText("Path bukan merupakan file biasa.", "The path is not a regular file."));
        }
        const mimeType = await sniffMedia(filePath);
        if (!mimeType.startsWith("video/")) {
          throw new Error(studio.db.uiText("File harus berupa video MP4 atau MOV.", "Choose an MP4 or MOV video file."));
        }
        let durationSeconds: number | undefined;
        try {
          durationSeconds = (await probeVideo(filePath)).duration;
        } catch (error) {
          if (!(error instanceof MediaError && error.kind === "ffmpeg-missing")) throw error;
        }
        validateSelectionSeconds(kind, seconds, durationSeconds, studio.db.appLocale());

        const tmpDir = join(studio.db.dir, "tmp", "import", `local-${randomUUID()}`);
        await mkdir(tmpDir, { recursive: true, mode: 0o700 });
        const output = join(tmpDir, `selected.${kind === "clip" ? "mp4" : "jpg"}`);
        try {
          requestSignal?.throwIfAborted();
          await services.selectMedia({
            source: filePath,
            output,
            kind,
            seconds,
            ...(requestSignal ? { signal: requestSignal } : {}),
          });
          requestSignal?.throwIfAborted();
          const buffer = await readFile(output);
          const outMime = sniffMediaBytes(buffer);
          if (kind === "frame" && !outMime.startsWith("image/")) {
            throw new Error(studio.db.uiText("Hasil pemilihan frame bukan gambar.", "The selected frame is not an image."));
          }
          if (kind === "clip" && !outMime.startsWith("video/")) {
            throw new Error(studio.db.uiText("Hasil potongan bukan video.", "The trimmed clip is not a video."));
          }
          const stem = basename(filePath).replace(/\.[^.]+$/, "") || "video";
          const suffix = kind === "clip" ? "potongan.mp4" : "frame.jpg";
          return await studio.ingest(buffer, `${stem}-${suffix}`);
        } finally {
          await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
      }

      default:
        throw new Error(studio.db.uiText("Operasi impor media tidak dikenal.", "Unknown media import operation."));
    }
  }, studio.db.appLocale());
}

// ---------- Electron hidden-renderer launcher for services.selectMedia ----------
