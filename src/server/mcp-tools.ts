import { isAbsolute } from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
import { DEFAULT_LOCALE, resolveLocale, translate, type Locale } from "../core/locale.ts";
import {
  jobIdInputSchema,
  mcpJobOutputSchema,
  mcpStartJobOutputSchema,
  mcpUploadOutputSchema,
  projectJob,
  projectUpload,
  startJobInputSchema,
  toStartJobRequest,
  uploadMediaInputSchema,
  type McpJobBackend,
  type McpJobView,
  type McpStartJobResult,
  type McpUploadView,
} from "./mcp-operations.ts";

export type { McpJobBackend, McpJobView, McpStartJobResult, McpUploadView };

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

function toolError(error: unknown, fallback: string, locale: Locale = "id") {
  return {
    content: [{ type: "text" as const, text: formatToolError(error, fallback, locale) }],
    isError: true as const,
  };
}

async function resolveBackendLocale(backend: McpJobBackend): Promise<Locale> {
  try {
    return resolveLocale(await backend.getLocale?.());
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * Mendaftarkan tool MCP tahap 2 untuk operasi media dan job Prompt Studio.
 */
export function registerJobTools(server: McpServer, backend: McpJobBackend): void {
  server.registerTool(
    "upload_media",
    {
      title: "Unggah Media",
      description:
        "Mengunggah file gambar (PNG, JPEG, WebP) atau video (MP4, MOV, maksimal 15 detik) dari path lokal absolut ke Galeri dengan deduplikasi SHA-256.",
      inputSchema: uploadMediaInputSchema,
      outputSchema: mcpUploadOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ filePath }) => {
      if (!isAbsolute(filePath)) {
        const locale = await resolveBackendLocale(backend);
        return toolError(
          new Error(translate(locale, "Path file harus berupa path absolut lokal.", "The file path must be an absolute local path.")),
          translate(locale, "Path file tidak valid.", "Invalid file path."),
          locale,
        );
      }
      try {
        const upload = await backend.upload(filePath);
        return toolSuccess(projectUpload(upload));
      } catch (error) {
        const locale = await resolveBackendLocale(backend);
        return toolError(error, translate(locale, "Media gagal diunggah.", "Could not upload media."), locale);
      }
    },
  );

  server.registerTool(
    "start_job",
    {
      title: "Mulai Job Analisis",
      description:
        "Memulai job analisis prompt untuk menu character, composer, motion, atau reverse dengan pilihan runner dan media terunggah, lalu segera mengembalikan jobId.",
      inputSchema: startJobInputSchema,
      outputSchema: mcpStartJobOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const request = toStartJobRequest(args);
        const started =
          args.requestId !== undefined
            ? await backend.start(request, args.requestId)
            : await backend.start(request);
        const result: McpStartJobResult = { jobId: started.jobId };
        return toolSuccess(result);
      } catch (error) {
        const locale = await resolveBackendLocale(backend);
        return toolError(error, translate(locale, "Job analisis tidak dapat dimulai.", "Could not start analysis job."), locale);
      }
    },
  );

  server.registerTool(
    "get_job",
    {
      title: "Ambil Status & Hasil Job",
      description:
        "Mengambil status terkini, daftar prompt, panel, urutan lampiran Google Flow, peringatan, serta pesan penolakan atau error dari sebuah job.",
      inputSchema: jobIdInputSchema,
      outputSchema: mcpJobOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ jobId }) => {
      try {
        const job = await backend.get(jobId);
        const locale = await resolveBackendLocale(backend);
        return toolSuccess(projectJob(job, locale));
      } catch (error) {
        const locale = await resolveBackendLocale(backend);
        return toolError(error, translate(locale, "Status job tidak dapat diambil.", "Could not get job status."), locale);
      }
    },
  );

  server.registerTool(
    "cancel_job",
    {
      title: "Batalkan Job",
      description:
        "Membatalkan job analisis yang sedang berjalan berdasarkan jobId dan mengembalikan status job setelah pembatalan.",
      inputSchema: jobIdInputSchema,
      outputSchema: mcpJobOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ jobId }) => {
      try {
        const job = await backend.cancel(jobId);
        const locale = await resolveBackendLocale(backend);
        return toolSuccess(projectJob(job, locale));
      } catch (error) {
        const locale = await resolveBackendLocale(backend);
        return toolError(error, translate(locale, "Job gagal dibatalkan.", "Could not cancel job."), locale);
      }
    },
  );
}
