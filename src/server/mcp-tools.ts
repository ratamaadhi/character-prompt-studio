import { isAbsolute } from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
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

const FS_ERROR_MESSAGES: Record<string, string> = {
  ENOENT: "File tidak ditemukan.",
  EACCES: "Izin akses file ditolak.",
  EPERM: "Izin operasi file ditolak.",
  EISDIR: "Path menunjuk ke folder, bukan file.",
  ENOTDIR: "Bagian dari path bukan merupakan folder.",
};

function redactSensitiveText(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+\b/gi, "Bearer [REDACTED]")
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[REDACTED]@");
}

function formatToolError(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    const fsMessage = FS_ERROR_MESSAGES[code];
    if (fsMessage) return fsMessage;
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

function toolError(error: unknown, fallback: string) {
  return {
    content: [{ type: "text" as const, text: formatToolError(error, fallback) }],
    isError: true as const,
  };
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
        return toolError(new Error("Path file harus berupa path absolut lokal."), "Path file tidak valid.");
      }
      try {
        const upload = await backend.upload(filePath);
        return toolSuccess(projectUpload(upload));
      } catch (error) {
        return toolError(error, "Media gagal diunggah.");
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
        return toolError(error, "Job analisis tidak dapat dimulai.");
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
        return toolSuccess(projectJob(job));
      } catch (error) {
        return toolError(error, "Status job tidak dapat diambil.");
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
        return toolSuccess(projectJob(job));
      } catch (error) {
        return toolError(error, "Job gagal dibatalkan.");
      }
    },
  );
}
