import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { DEFAULT_LOCALE, resolveLocale, type Locale } from "../core/locale.ts";
import * as composer from "../core/prompt/composer.ts";
import { frameRatios, IMAGE_RATIOS } from "../core/prompt/ratio.ts";
import type { FfmpegStatus } from "../core/media/frames.ts";
import { IMAGE_ENGINES, IMAGEGEN_STATES } from "../core/runner/imagegen-availability.ts";
import type { StructuredMode } from "../core/runner/openai-compatible.ts";
import type { RunnerId } from "../core/runner/types.ts";
import {
  JOB_NAME_MAX,
  type ConnectionView,
  type GalleryItem,
  type ImagegenStatus,
  type Job,
  type JobStatus,
  type JobSummary,
  type Menu,
  type ReversePartsResult,
  type RunnerChoice,
  type SavedCharacter,
  type VisionStatus,
} from "./contract.ts";
import {
  isAbsoluteLocalPath,
  mcpJobOutputSchema,
  mcpPanelSchema,
  mcpStartJobOutputSchema,
  mcpUploadOutputSchema,
  projectJob,
  projectUpload,
  runnerSelectionSchema,
  type McpJobView,
} from "./mcp-operations.ts";

export type WorkspaceMcpCall = (path: string, data: object, signal?: AbortSignal) => Promise<unknown>;

export interface WorkspaceMcpOptions {
  getLocale?: () => Promise<Locale> | Locale;
}

export interface WorkspaceMediaInput {
  uploadId: string;
  variant?: "original" | "preview";
  destination?: string;
}

export type WorkspaceMediaHandler = (
  operation: string,
  input: WorkspaceMediaInput,
  signal?: AbortSignal,
) => Promise<unknown>;

export const WORKSPACE_MCP_PATHS = {
  jobAnalysis: "/workspace/jobs/analysis",
  jobPanel: "/workspace/jobs/panel",
  jobUpdateAnalysis: "/workspace/jobs/update-analysis",
  jobRegenerateSlot: "/workspace/jobs/regenerate-slot",
  composerPreview: "/workspace/jobs/composer-preview",
  composerRegenerateDraft: "/workspace/jobs/composer-regenerate-draft",
  reverseParts: "/workspace/jobs/reverse-parts",
  setReverseParts: "/workspace/jobs/set-reverse-parts",
  refineReversePart: "/workspace/jobs/refine-reverse-part",
  jobsList: "/workspace/jobs/list",
  jobRename: "/workspace/jobs/rename",
  jobsArchive: "/workspace/jobs/archive",
  jobDuplicate: "/workspace/jobs/duplicate",
  galleryList: "/workspace/gallery/list",
  galleryItem: "/workspace/gallery/item",
  galleryTrash: "/workspace/gallery/trash",
  charactersList: "/workspace/characters/list",
  characterGet: "/workspace/characters/get",
  characterSave: "/workspace/characters/save",
  characterRename: "/workspace/characters/rename",
  runnersList: "/workspace/settings/runners",
  settingsOverview: "/workspace/settings/overview",
  visionTest: "/workspace/settings/vision-test",
  mediaLookup: "/workspace/media/lookup",
} as const;

const runnerIds = [
  "claude-code",
  "codex",
  "opencode",
  "antigravity",
  "openai-compatible",
] as const satisfies readonly RunnerId[];
const menus = ["character", "composer", "motion", "reverse"] as const satisfies readonly Menu[];
const jobStatuses = ["running", "done", "failed", "cancelled"] as const satisfies readonly JobStatus[];
const structuredModes = ["json_schema", "json_object", "prompt"] as const satisfies readonly StructuredMode[];
const reversePartGroups = ["subject", "pose", "outfit", "element", "text", "scene", "direction"] as const;
const reverseElementKinds = ["panel", "prop", "figure", "scenery", "graphic"] as const;
const reversePartModes = ["keep", "placeholder", "custom", "remove"] as const;
const galleryKinds = ["all", "image", "video", "generated"] as const;
const gallerySorts = ["lastUsed", "created"] as const;
const mediaVariants = ["original", "preview"] as const;
const composerDraftSlots = ["identity", "variants", "outfit", "scene", "light", "direction"] as const;

const regeneratableSlots = [
  // Character
  "human",
  "animal",
  "pose",
  "heldItem",
  "clothing",
  "wornItems",
  "environment",
  // Composer
  "identity",
  "variants",
  "outfit",
  "scene",
  "light",
  "direction",
  "warnings",
  // Motion
  "pronoun",
  "skinTone",
  "bodyProportions",
  "motion",
  "expression",
  "clothDynamics",
  "lighting",
  "camera",
  "objectBoundMotion",
  "strippedReferenceItems",
  // Reverse
  "format",
  "medium",
  "anchors",
  "style",
  "subject",
  "elements",
  "text",
  "layout",
  "avoid",
] as const;

const nonEmptyString = (message: string) => z.string().trim().min(1, message);

const reversePartIdSchema = z
  .string()
  .regex(/^(subject|scene|direction|(pose|outfit|element|text):\d+)$/, "ID bagian Reverse tidak valid.");

const reversePartSettingInputSchema = z
  .strictObject({
    mode: z.enum(reversePartModes).describe("Mode bagian Template gaya (keep, placeholder, custom, atau remove)."),
    text: z.string().optional().describe("Teks kustom saat mode bernilai custom."),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "custom" && (!value.text || !value.text.trim())) {
      ctx.addIssue({
        code: "custom",
        path: ["text"],
        message: "Teks wajib diisi untuk mode custom.",
      });
    }
  });

const analysisRecordSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => !Array.isArray(value), "Objek analisis harus berupa JSON object.");

// ---------- Input schemas ----------

export const getJobAnalysisInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job yang analisisnya akan dibaca."),
});

export const editPanelTextInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job yang panelnya akan diedit."),
  index: z.number().int().min(0, "Indeks panel tidak boleh negatif.").describe("Indeks panel 0-based."),
  text: z
    .string()
    .refine((value) => value.trim().length > 0, "Teks prompt panel wajib diisi.")
    .describe("Teks prompt lengkap pengganti untuk panel tersebut."),
});

export const updateJobAnalysisInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job yang analisisnya akan diperbarui."),
  analysis: analysisRecordSchema.describe("Objek JSON analisis sesuai menu job untuk dirakit ulang."),
  ratios: z
    .strictObject({
      ratio: z.enum(IMAGE_RATIOS).optional().describe("Rasio baru untuk Composer atau prompt Base Karakter; auto hanya untuk Karakter."),
      sheetRatio: z.enum(IMAGE_RATIOS).optional().describe("Rasio baru untuk prompt Sheet Karakter."),
    })
    .optional()
    .describe("Rasio output baru; kosongkan untuk mempertahankan rasio job."),
});

export const regenerateJobSlotInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job selesai yang slotnya akan dibuat ulang."),
  slot: z.enum(regeneratableSlots).describe("Nama slot analisis yang akan dibuat ulang oleh runner."),
});

export const previewComposerAnalysisInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job Composer selesai."),
  analysis: composer.analysisSchema.describe("Draf analisis Composer yang akan dipratinjau perakitannya."),
  ratio: z.enum(frameRatios).optional().describe("Rasio output untuk pratinjau; bawaan mengikuti job."),
});

export const regenerateComposerDraftInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job Composer selesai."),
  slot: z.enum(composerDraftSlots).describe("Slot Composer yang akan dibuat ulang pada draf."),
  analysis: composer.analysisSchema.describe("Draf analisis Composer saat ini sebagai konteks."),
});

export const getReversePartsInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job Reverse selesai."),
});

export const setReversePartsInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job Reverse selesai."),
  parts: z
    .record(reversePartIdSchema, reversePartSettingInputSchema)
    .describe("Peta pengaturan per ID bagian Reverse (mis. subject, scene, outfit:0)."),
});

export const refineReversePartInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job Reverse selesai."),
  partId: reversePartIdSchema.describe("ID bagian Reverse yang teksnya akan dirapikan."),
  text: nonEmptyString("Teks wajib diisi.").describe("Teks masukan pengguna yang akan dirapikan menjadi frasa Inggris."),
});

export const listJobsInputSchema = z.strictObject({
  archived: z
    .boolean()
    .optional()
    .describe("Filter status arsip: false untuk Riwayat aktif, true untuk Arsip, kosong untuk semua."),
  menu: z.enum(menus).optional().describe("Filter opsional berdasarkan menu (character, composer, motion, reverse)."),
  status: z.enum(jobStatuses).optional().describe("Filter opsional berdasarkan status job."),
  query: z.string().optional().describe("Kata kunci pencarian pada nama, nomor job, label runner, atau cuplikan prompt."),
  limit: z.number().int().min(1).max(200).optional().describe("Batas jumlah job yang dikembalikan (1–200, bawaan 50)."),
});

export const renameJobInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job yang akan diberi nama atau diganti namanya."),
  name: z
    .string()
    .refine(
      (value) => value.trim().replace(/\s+/g, " ").length <= JOB_NAME_MAX,
      `Nama job maksimal ${JOB_NAME_MAX} karakter.`,
    )
    .describe("Nama baru untuk job; string kosong menghapus nama kustom."),
});

export const archiveJobsInputSchema = z.strictObject({
  jobIds: z
    .array(nonEmptyString("Setiap ID job wajib diisi."))
    .min(1, "Minimal satu ID job wajib diisi.")
    .max(100, "Maksimal 100 job per operasi.")
    .describe("Daftar ID job yang akan diarsipkan atau dipulihkan."),
  archived: z.boolean().describe("true untuk mengarsipkan ke Arsip, false untuk memulihkan ke Riwayat."),
});

export const duplicateJobInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job sumber yang runner dan inputnya akan diduplikasi."),
  requestId: nonEmptyString("requestId tidak boleh kosong.")
    .optional()
    .describe("ID permintaan opsional untuk idempotensi saat pengulangan panggilan."),
});

export const listGalleryInputSchema = z.strictObject({
  trashed: z.boolean().optional().describe("false untuk Galeri aktif (bawaan), true untuk Sampah."),
  query: z.string().optional().describe("Kata kunci pencarian pada nama file media."),
  kind: z.enum(galleryKinds).optional().describe("Filter jenis media: all, image, video, atau generated."),
  sort: z.enum(gallerySorts).optional().describe("Urutan daftar: lastUsed (bawaan) atau created."),
});

export const getMediaItemInputSchema = z.strictObject({
  uploadId: nonEmptyString("uploadId media wajib diisi.").describe("ID media di Galeri atau Sampah."),
});

export const trashMediaInputSchema = z.strictObject({
  uploadIds: z
    .array(nonEmptyString("Setiap uploadId wajib diisi."))
    .min(1, "Minimal satu uploadId wajib diisi.")
    .max(100, "Maksimal 100 media per operasi.")
    .describe("Daftar ID media yang dipindahkan ke Sampah atau dipulihkan."),
  trashed: z.boolean().describe("true untuk memindahkan ke Sampah, false untuk memulihkan ke Galeri."),
});

export const listSavedCharactersInputSchema = z.strictObject({
  query: z.string().optional().describe("Kata kunci pencarian pada nama atau identitas Karakter Tersimpan."),
});

export const getSavedCharacterInputSchema = z.strictObject({
  characterId: nonEmptyString("ID karakter wajib diisi.").describe("ID Karakter Tersimpan."),
});

export const saveCharacterInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job Karakter selesai untuk disimpan sebagai Karakter Tersimpan."),
  name: nonEmptyString("Nama karakter wajib diisi.").describe("Nama tampilan untuk Karakter Tersimpan."),
});

export const renameSavedCharacterInputSchema = z.strictObject({
  characterId: nonEmptyString("ID karakter wajib diisi.").describe("ID Karakter Tersimpan yang akan diganti namanya."),
  name: nonEmptyString("Nama karakter wajib diisi.").describe("Nama baru untuk Karakter Tersimpan."),
});

export const listRunnersInputSchema = z.strictObject({
  refresh: z.boolean().optional().describe("true untuk mendeteksi ulang CLI dan daftar model runner."),
});

export const getSettingsInputSchema = z.strictObject({
  refresh: z.boolean().optional().describe("true untuk memeriksa ulang status kesiapan Generate Codex."),
});

export const previewMediaInputSchema = z.strictObject({
  uploadId: nonEmptyString("uploadId media wajib diisi.").describe("ID media yang akan dipratinjau."),
  variant: z
    .enum(mediaVariants)
    .optional()
    .describe("Varian media yang diambil: preview (bawaan, WebP gambar ≤1280 px) atau original."),
});

export const exportMediaInputSchema = z.strictObject({
  uploadId: nonEmptyString("uploadId media wajib diisi.").describe("ID media yang akan diekspor."),
  destination: nonEmptyString("Path tujuan ekspor wajib diisi.")
    .refine(isAbsoluteLocalPath, "Path tujuan ekspor harus berupa path absolut lokal.")
    .describe("Path absolut lokal file tujuan untuk menyimpan hasil ekspor."),
  variant: z.enum(mediaVariants).optional().describe("Varian media yang diekspor: original (bawaan) atau preview."),
});

export const mediaLookupInputSchema = z.strictObject({
  uploadId: nonEmptyString("uploadId media wajib diisi."),
  variant: z.enum(mediaVariants).optional(),
});

// ---------- Output schemas & safe projections ----------

export const mcpJobAnalysisOutputSchema = z.object({
  jobId: z.string(),
  number: z.number(),
  menu: z.enum(menus),
  status: z.enum(jobStatuses),
  rawEdited: z.boolean(),
  savedCharacterId: z.string().optional(),
  savedIdentity: z.string().optional(),
  analysis: z.record(z.string(), z.unknown()).nullable(),
  panels: z.array(mcpPanelSchema),
});

export const mcpComposerPreviewOutputSchema = z.object({
  prompts: z.array(z.string()),
  warnings: z.array(z.string()),
  policySwaps: z.array(z.string()),
  refusal: z.string().nullable(),
});

export const mcpComposerDraftOutputSchema = z.object({
  analysis: z.record(z.string(), z.unknown()),
});

const reverseBoxOutputSchema = z.array(z.number()).min(4).max(4);

const reverseRegionOutputSchema = z.object({
  box: reverseBoxOutputSchema,
  location: z.string(),
});

const reversePartItemOutputSchema = z.object({
  id: z.string(),
  group: z.enum(reversePartGroups),
  kind: z.enum(reverseElementKinds).optional(),
  label: z.string(),
  original: z.string(),
  locations: z.array(z.string()),
  modes: z.array(z.enum(reversePartModes)),
  defaultMode: z.enum(reversePartModes),
  regions: z.array(reverseRegionOutputSchema).optional(),
  setting: z.object({
    mode: z.enum(reversePartModes),
    text: z.string().optional(),
  }),
  placeholder: z.string().optional(),
});

export const mcpReversePartsOutputSchema = z.object({
  parts: z.array(reversePartItemOutputSchema),
  upgraded: z.boolean(),
  overlay: z.boolean(),
});

export const mcpRefineReversePartOutputSchema = z.object({
  text: z.string(),
  warnings: z.array(z.string()),
});

export const mcpJobSummarySchema = z.object({
  id: z.string(),
  number: z.number(),
  name: z.string().optional(),
  menu: z.enum(menus),
  status: z.enum(jobStatuses),
  createdAt: z.string(),
  runnerLabel: z.string(),
  firstPromptExcerpt: z.string().optional(),
  refused: z.boolean().optional(),
  archived: z.boolean().optional(),
  generationCount: z.number().optional(),
});

export const mcpJobListOutputSchema = z.object({
  total: z.number(),
  items: z.array(mcpJobSummarySchema),
});

export const mcpRenameJobOutputSchema = z.object({
  jobId: z.string(),
  name: z.string().nullable(),
});

export const mcpArchiveJobsOutputSchema = z.object({
  changedIds: z.array(z.string()),
  archived: z.boolean(),
});

export const mcpGalleryUsageSchema = z.object({
  jobs: z.array(z.object({ id: z.string(), number: z.number() })),
  characters: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const mcpGalleryItemOutputSchema = mcpUploadOutputSchema.extend({
  usedBy: mcpGalleryUsageSchema,
  originJob: z
    .object({
      id: z.string(),
      number: z.number(),
      menu: z.enum(menus),
    })
    .optional(),
});

export const mcpGalleryListOutputSchema = z.object({
  trashed: z.boolean(),
  total: z.number(),
  items: z.array(mcpGalleryItemOutputSchema),
});

export const mcpMediaItemOutputSchema = z.object({
  item: mcpGalleryItemOutputSchema,
  inTrash: z.boolean(),
  availableForUse: z.boolean(),
});

export const mcpTrashMediaOutputSchema = z.object({
  changedIds: z.array(z.string()),
  trashed: z.boolean(),
});

export const mcpSavedCharacterOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  identity: z.string(),
  sourceUpload: mcpUploadOutputSchema,
  basePrompt: z.string(),
  sheetPrompt: z.string(),
  createdAt: z.string(),
});

export const mcpSavedCharacterListOutputSchema = z.object({
  items: z.array(mcpSavedCharacterOutputSchema),
});

export const mcpVisionStatusOutputSchema = z.object({
  passed: z.boolean(),
  reason: z.string().optional(),
  testedAt: z.string(),
});

export const mcpRunnerModelSchema = z.object({
  id: z.string(),
  label: z.string(),
  vision: mcpVisionStatusOutputSchema.nullable(),
});

export const mcpRunnerChoiceSchema = z.object({
  key: z.string(),
  runnerId: z.enum(runnerIds),
  connectionId: z.string().optional(),
  accountId: z.string().optional(),
  label: z.string(),
  installed: z.boolean(),
  version: z.string().optional(),
  error: z.string().optional(),
  models: z.array(mcpRunnerModelSchema),
});

export const mcpRunnerListOutputSchema = z.object({
  runners: z.array(mcpRunnerChoiceSchema),
});

export const mcpConnectionViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseUrl: z.string(),
  defaultModel: z.string(),
  maskedKey: z.string(),
  structuredMode: z.enum(structuredModes).optional(),
});

export const mcpFfmpegStatusSchema = z.object({
  available: z.boolean(),
  ffmpegVersion: z.string().optional(),
  ffprobeVersion: z.string().optional(),
  error: z.string().optional(),
});

export const mcpImagegenStatusSchema = z.object({
  enabled: z.boolean(),
  engine: z.enum(IMAGE_ENGINES),
  state: z.enum(IMAGEGEN_STATES),
  accountId: z.string().optional(),
  version: z.string().optional(),
  reason: z.string().optional(),
  test: mcpVisionStatusOutputSchema.optional(),
  checkedAt: z.string(),
});

export const mcpYtdlpStatusSchema = z.object({
  hosted: z.boolean(),
  installed: z.boolean(),
  system: z.boolean().optional(),
  version: z.string().optional(),
  checkedAt: z.string().optional(),
});

export const mcpSettingsOutputSchema = z.object({
  connections: z.array(mcpConnectionViewSchema),
  ffmpeg: mcpFfmpegStatusSchema,
  imagegen: mcpImagegenStatusSchema,
  ytdlp: mcpYtdlpStatusSchema,
});

export const mcpMediaLookupOutputSchema = z.object({
  upload: mcpUploadOutputSchema,
  uploadId: z.string(),
  variant: z.enum(mediaVariants),
  fileName: z.string(),
  mimeType: z.string(),
  size: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export const mcpMediaPreviewOutputSchema = z.object({
  uploadId: z.string(),
  variant: z.enum(mediaVariants),
  fileName: z.string().optional(),
  mimeType: z.string(),
  size: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  hasImageContent: z.boolean(),
  upload: mcpUploadOutputSchema.optional(),
});

export const mcpMediaExportOutputSchema = z.object({
  exported: z.boolean(),
  uploadId: z.string(),
  variant: z.enum(mediaVariants),
  fileName: z.string().optional(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
});

export type McpJobAnalysisView = z.infer<typeof mcpJobAnalysisOutputSchema>;
export type McpComposerPreviewView = z.infer<typeof mcpComposerPreviewOutputSchema>;
export type McpReversePartsView = z.infer<typeof mcpReversePartsOutputSchema>;
export type McpJobSummaryView = z.infer<typeof mcpJobSummarySchema>;
export type McpGalleryItemView = z.infer<typeof mcpGalleryItemOutputSchema>;
export type McpSavedCharacterView = z.infer<typeof mcpSavedCharacterOutputSchema>;
export type McpRunnerChoiceView = z.infer<typeof mcpRunnerChoiceSchema>;
export type McpSettingsOverviewView = z.infer<typeof mcpSettingsOutputSchema>;
export type McpMediaLookupView = z.infer<typeof mcpMediaLookupOutputSchema>;
export type McpMediaPreviewView = z.infer<typeof mcpMediaPreviewOutputSchema>;
export type McpMediaExportView = z.infer<typeof mcpMediaExportOutputSchema>;

// ---------- Redaction & error helpers ----------

const FS_ERROR_MESSAGES: Record<string, string> = {
  ENOENT: "File tidak ditemukan.",
  EACCES: "Izin akses file ditolak.",
  EPERM: "Izin operasi file ditolak.",
  EISDIR: "Path menunjuk ke folder, bukan file.",
  ENOTDIR: "Bagian dari path bukan merupakan folder.",
};

export function redactSensitiveText(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+\b/gi, "Bearer [REDACTED]")
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[REDACTED]@");
}

function sanitizeDiagnosticText(text: string, knownPaths: Array<string | undefined> = []): string {
  let out = redactSensitiveText(text);
  for (const knownPath of knownPaths) {
    if (knownPath) out = out.replaceAll(knownPath, "[PATH]");
  }
  out = out
    .replace(/Path manual\s+"[^"]*"/gi, "Path manual")
    .replace(/(^|[\s"'(=])((?:\/[A-Za-z0-9._-]+){2,}|[A-Za-z]:\\[^\s"']+|\\\\[^\s"']+)/g, "$1[PATH]");
  return out;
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

// ---------- Safe projection functions ----------

export function projectJobAnalysis(job: Job): McpJobAnalysisView {
  const analysis =
    job.analysis && typeof job.analysis === "object" && !Array.isArray(job.analysis)
      ? redactValue(job.analysis as Record<string, unknown>)
      : null;
  return mcpJobAnalysisOutputSchema.parse({
    jobId: job.id,
    number: job.number,
    menu: job.menu,
    status: job.status,
    rawEdited: job.rawEdited ?? false,
    ...(job.input.menu === "composer" || job.input.menu === "reverse"
      ? {
          ...(job.input.savedCharacterId ? { savedCharacterId: job.input.savedCharacterId } : {}),
          ...(job.input.savedIdentity ? { savedIdentity: redactSensitiveText(job.input.savedIdentity) } : {}),
        }
      : {}),
    analysis,
    panels: job.panels ?? [],
  });
}

export function projectJobSummary(summary: JobSummary): McpJobSummaryView {
  return mcpJobSummarySchema.parse({
    id: summary.id,
    number: summary.number,
    ...(summary.name !== undefined ? { name: redactSensitiveText(summary.name) } : {}),
    menu: summary.menu,
    status: summary.status,
    createdAt: summary.createdAt,
    runnerLabel: redactSensitiveText(summary.runnerLabel),
    ...(summary.firstPromptExcerpt !== undefined
      ? { firstPromptExcerpt: redactSensitiveText(summary.firstPromptExcerpt) }
      : {}),
    ...(summary.refused ? { refused: true } : {}),
    ...(summary.archived ? { archived: true } : {}),
    ...(summary.generationCount !== undefined ? { generationCount: summary.generationCount } : {}),
  });
}

export function projectGalleryItem(item: GalleryItem): McpGalleryItemView {
  return mcpGalleryItemOutputSchema.parse({
    ...projectUpload(item),
    usedBy: {
      jobs: item.usedBy.jobs.map((j) => ({ id: j.id, number: j.number })),
      characters: item.usedBy.characters.map((c) => ({ id: c.id, name: redactSensitiveText(c.name) })),
    },
    ...(item.originJob ? { originJob: item.originJob } : {}),
  });
}

export function projectSavedCharacter(character: SavedCharacter): McpSavedCharacterView {
  return mcpSavedCharacterOutputSchema.parse({
    id: character.id,
    name: redactSensitiveText(character.name),
    identity: redactSensitiveText(character.identity),
    sourceUpload: projectUpload(character.sourceUpload),
    basePrompt: redactSensitiveText(character.basePrompt),
    sheetPrompt: redactSensitiveText(character.sheetPrompt),
    createdAt: character.createdAt,
  });
}

export function projectRunnerChoice(choice: RunnerChoice): McpRunnerChoiceView {
  return mcpRunnerChoiceSchema.parse({
    key: choice.key,
    runnerId: choice.runnerId,
    ...(choice.connectionId !== undefined ? { connectionId: choice.connectionId } : {}),
    ...(choice.accountId !== undefined ? { accountId: choice.accountId } : {}),
    label: redactSensitiveText(choice.label),
    installed: choice.installed,
    ...(choice.version !== undefined ? { version: choice.version } : {}),
    ...(choice.error !== undefined
      ? { error: sanitizeDiagnosticText(choice.error, [choice.path, choice.manualPath]) }
      : {}),
    models: choice.models.map((m) => ({
      id: m.id,
      label: redactSensitiveText(m.label),
      vision: m.vision
        ? {
            passed: m.vision.passed,
            ...(m.vision.reason !== undefined ? { reason: sanitizeDiagnosticText(m.vision.reason) } : {}),
            testedAt: m.vision.testedAt,
          }
        : null,
    })),
  });
}

export function projectSettingsOverview(input: {
  connections: ConnectionView[];
  ffmpeg: FfmpegStatus;
  imagegen: ImagegenStatus;
  ytdlp: { hosted: boolean; installed: boolean; system?: boolean; version?: string; checkedAt?: string };
}): McpSettingsOverviewView {
  return mcpSettingsOutputSchema.parse({
    connections: input.connections.map((c) => ({
      id: c.id,
      name: redactSensitiveText(c.name),
      baseUrl: redactSensitiveText(c.baseUrl),
      defaultModel: c.defaultModel,
      maskedKey: c.maskedKey,
      ...(c.structuredMode !== undefined ? { structuredMode: c.structuredMode } : {}),
    })),
    ffmpeg: {
      available: input.ffmpeg.available,
      ...(input.ffmpeg.ffmpegVersion !== undefined ? { ffmpegVersion: input.ffmpeg.ffmpegVersion } : {}),
      ...(input.ffmpeg.ffprobeVersion !== undefined ? { ffprobeVersion: input.ffmpeg.ffprobeVersion } : {}),
      ...(input.ffmpeg.error !== undefined
        ? { error: sanitizeDiagnosticText(input.ffmpeg.error, [input.ffmpeg.ffmpegPath, input.ffmpeg.ffprobePath]) }
        : {}),
    },
    imagegen: {
      enabled: input.imagegen.enabled,
      engine: input.imagegen.engine,
      state: input.imagegen.state,
      ...(input.imagegen.accountId !== undefined ? { accountId: input.imagegen.accountId } : {}),
      ...(input.imagegen.version !== undefined ? { version: input.imagegen.version } : {}),
      ...(input.imagegen.reason !== undefined ? { reason: sanitizeDiagnosticText(input.imagegen.reason) } : {}),
      ...(input.imagegen.test !== undefined
        ? {
            test: {
              passed: input.imagegen.test.passed,
              ...(input.imagegen.test.reason !== undefined
                ? { reason: sanitizeDiagnosticText(input.imagegen.test.reason) }
                : {}),
              testedAt: input.imagegen.test.testedAt,
            },
          }
        : {}),
      checkedAt: input.imagegen.checkedAt,
    },
    ytdlp: {
      hosted: input.ytdlp.hosted,
      installed: input.ytdlp.installed,
      ...(input.ytdlp.system !== undefined ? { system: input.ytdlp.system } : {}),
      ...(input.ytdlp.version !== undefined ? { version: input.ytdlp.version } : {}),
      ...(input.ytdlp.checkedAt !== undefined ? { checkedAt: input.ytdlp.checkedAt } : {}),
    },
  });
}

export function projectVisionStatus(status: VisionStatus): z.infer<typeof mcpVisionStatusOutputSchema> {
  return mcpVisionStatusOutputSchema.parse({
    passed: status.passed,
    ...(status.reason !== undefined ? { reason: sanitizeDiagnosticText(status.reason) } : {}),
    testedAt: status.testedAt,
  });
}

export function projectReverseParts(result: ReversePartsResult): McpReversePartsView {
  return mcpReversePartsOutputSchema.parse(redactValue(result));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function extractBase64Image(raw: Record<string, unknown>): { data: string; mimeType: string } | null {
  const mimeType =
    typeof raw.mimeType === "string"
      ? raw.mimeType
      : typeof raw.mime === "string"
        ? raw.mime
        : typeof raw.contentType === "string"
          ? raw.contentType
          : undefined;
  if (!mimeType || !mimeType.startsWith("image/")) return null;

  if (typeof raw.data === "string" && raw.data.length > 0) {
    return { data: raw.data, mimeType };
  }
  if (typeof raw.base64 === "string" && raw.base64.length > 0) {
    return { data: raw.base64, mimeType };
  }
  if (raw.bytes instanceof Uint8Array && raw.bytes.byteLength > 0) {
    return { data: Buffer.from(raw.bytes).toString("base64"), mimeType };
  }
  return null;
}

async function projectWorkspaceJob(value: unknown, options?: WorkspaceMcpOptions): Promise<McpJobView> {
  if (value && typeof value === "object" && "input" in value) {
    let locale = DEFAULT_LOCALE;
    try {
      locale = resolveLocale(await options?.getLocale?.());
    } catch {
      // A transient locale lookup failure must not turn an applied edit into a failed tool call.
    }
    return projectJob(value as Job, locale);
  }
  return mcpJobOutputSchema.parse(value);
}

/**
 * Mendaftarkan tool MCP tahap 3 untuk penyuntingan, galeri/sampah reversibel,
 * riwayat/arsip, karakter tersimpan, pengaturan baca-saja, uji vision, serta
 * pratinjau/ekspor media.
 */
export function registerWorkspaceTools(
  server: McpServer,
  call: WorkspaceMcpCall,
  media?: WorkspaceMediaHandler,
  options?: WorkspaceMcpOptions,
): void {
  const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const edit = { ...read, readOnlyHint: false };
  const run = { ...edit, idempotentHint: false, openWorldHint: true };

  function invoke<T extends Record<string, unknown>>(
    path: string,
    project: (value: unknown) => T | Promise<T>,
    fallback: string,
  ) {
    return async (args: object, context: { mcpReq: { signal: AbortSignal } }) => {
      try {
        return toolSuccess(await project(await call(path, args, context.mcpReq.signal)));
      } catch (error) {
        return toolError(error, fallback);
      }
    };
  }
  // ---------- Editing ----------

  server.registerTool(
    "get_job_analysis",
    {
      title: "Ambil Analisis Job",
      description:
        "Membaca JSON analisis terstruktur per blok serta daftar panel saat ini dari suatu job untuk keperluan penyuntingan.",
      inputSchema: getJobAnalysisInputSchema,
      outputSchema: mcpJobAnalysisOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.jobAnalysis, result => mcpJobAnalysisOutputSchema.parse(redactValue(result)), "Data analisis job gagal diambil."),
  );

  server.registerTool(
    "edit_panel_text",
    {
      title: "Edit Teks Panel",
      description:
        "Mengubah teks prompt mentah pada panel tertentu berdasarkan indeks 0-based dan menandai job sebagai suntingan manual.",
      inputSchema: editPanelTextInputSchema,
      outputSchema: mcpJobOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.jobPanel, value => projectWorkspaceJob(value, options), "Teks panel gagal disimpan."),
  );

  server.registerTool(
    "update_job_analysis",
    {
      title: "Simpan & Rakit Ulang Analisis",
      description:
        "Memvalidasi objek JSON analisis yang telah disunting lalu merakit ulang seluruh panel prompt secara deterministik.",
      inputSchema: updateJobAnalysisInputSchema,
      outputSchema: mcpJobOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.jobUpdateAnalysis, value => projectWorkspaceJob(value, options), "Analisis job gagal diperbarui."),
  );

  server.registerTool(
    "regenerate_job_slot",
    {
      title: "Buat Ulang Slot Analisis",
      description:
        "Meminta runner job membuat ulang satu slot analisis sambil mempertahankan field lain, lalu merakit ulang prompt.",
      inputSchema: regenerateJobSlotInputSchema,
      outputSchema: mcpJobOutputSchema,
      annotations: run,
    },
    invoke(WORKSPACE_MCP_PATHS.jobRegenerateSlot, value => projectWorkspaceJob(value, options), "Slot analisis gagal dibuat ulang."),
  );

  server.registerTool(
    "preview_composer_analysis",
    {
      title: "Pratinjau Draf Composer",
      description:
        "Merakit pratinjau prompt, peringatan, dan filter kata Flow dari draf analisis Composer tanpa menyimpannya ke job.",
      inputSchema: previewComposerAnalysisInputSchema,
      outputSchema: mcpComposerPreviewOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.composerPreview, result => mcpComposerPreviewOutputSchema.parse(redactValue(result)), "Pratinjau draf Composer gagal dibuat."),
  );

  server.registerTool(
    "regenerate_composer_draft",
    {
      title: "Buat Ulang Slot Draf Composer",
      description:
        "Membuat ulang satu slot pada draf analisis Composer melalui runner tanpa menimpa data job yang tersimpan.",
      inputSchema: regenerateComposerDraftInputSchema,
      outputSchema: mcpComposerDraftOutputSchema,
      annotations: run,
    },
    invoke(WORKSPACE_MCP_PATHS.composerRegenerateDraft, result => mcpComposerDraftOutputSchema.parse(redactValue(result)), "Slot draf Composer gagal dibuat ulang."),
  );

  server.registerTool(
    "get_reverse_parts",
    {
      title: "Ambil Bagian Reverse",
      description:
        "Mengambil daftar bagian Template gaya Reverse, mode yang diizinkan per bagian, placeholder bawaan, serta pengaturan aktif.",
      inputSchema: getReversePartsInputSchema,
      outputSchema: mcpReversePartsOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.reverseParts, value => projectReverseParts(value as ReversePartsResult), "Bagian Reverse gagal diambil."),
  );

  server.registerTool(
    "set_reverse_parts",
    {
      title: "Ubah Bagian Reverse",
      description:
        "Menyimpan mode dan teks kustom bagian Template gaya Reverse sesuai mode yang diizinkan lalu merakit ulang prompt serta instruksi edit.",
      inputSchema: setReversePartsInputSchema,
      outputSchema: mcpJobOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.setReverseParts, value => projectWorkspaceJob(value, options), "Pengaturan bagian Reverse gagal disimpan."),
  );

  server.registerTool(
    "refine_reverse_part",
    {
      title: "Perhalus Teks Bagian Reverse",
      description:
        "Meminta runner merapikan teks kustom pengguna menjadi frasa bahasa Inggris yang selaras dengan gaya analisis Reverse.",
      inputSchema: refineReversePartInputSchema,
      outputSchema: mcpRefineReversePartOutputSchema,
      annotations: run,
    },
    invoke(WORKSPACE_MCP_PATHS.refineReversePart, result => mcpRefineReversePartOutputSchema.parse(redactValue(result)), "Teks bagian Reverse gagal dirapikan."),
  );

  // ---------- History & Archive ----------

  server.registerTool(
    "list_jobs",
    {
      title: "Daftar Riwayat & Arsip Job",
      description:
        "Mencari dan menyaring ringkasan job di Riwayat maupun Arsip berdasarkan status arsip, menu, status job, dan kata kunci.",
      inputSchema: listJobsInputSchema,
      outputSchema: mcpJobListOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.jobsList, result => mcpJobListOutputSchema.parse(redactValue(result)), "Daftar job gagal dimuat."),
  );

  server.registerTool(
    "rename_job",
    {
      title: "Ubah Nama Job",
      description:
        "Memberi atau mengubah nama kustom pada job (maksimal 60 karakter); kirim string kosong untuk menghapus nama kustom.",
      inputSchema: renameJobInputSchema,
      outputSchema: mcpRenameJobOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.jobRename, result => mcpRenameJobOutputSchema.parse(redactValue(result)), "Nama job gagal diubah."),
  );

  server.registerTool(
    "archive_jobs",
    {
      title: "Arsipkan atau Pulihkan Job",
      description:
        "Memindahkan job selesai ke Arsip atau memulihkannya kembali ke Riwayat secara reversibel (job berjalan tetap di Riwayat).",
      inputSchema: archiveJobsInputSchema,
      outputSchema: mcpArchiveJobsOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.jobsArchive, result => mcpArchiveJobsOutputSchema.parse(result), "Status arsip job gagal diubah."),
  );

  server.registerTool(
    "duplicate_job",
    {
      title: "Duplikasi Job",
      description:
        "Memulai job baru menggunakan runner, model, dan konfigurasi input dari job yang sudah ada, lalu mengembalikan jobId baru.",
      inputSchema: duplicateJobInputSchema,
      outputSchema: mcpStartJobOutputSchema,
      annotations: run,
    },
    invoke(WORKSPACE_MCP_PATHS.jobDuplicate, result => mcpStartJobOutputSchema.parse(result), "Job gagal diduplikasi."),
  );

  // ---------- Gallery & Trash (reversible) ----------

  server.registerTool(
    "list_gallery",
    {
      title: "Daftar Galeri & Sampah Media",
      description:
        "Menampilkan dan menyaring daftar media di Galeri aktif atau Sampah beserta informasi pemakaian oleh job dan Karakter Tersimpan.",
      inputSchema: listGalleryInputSchema,
      outputSchema: mcpGalleryListOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.galleryList, result => mcpGalleryListOutputSchema.parse(redactValue(result)), "Daftar Galeri gagal dimuat."),
  );

  server.registerTool(
    "get_media_item",
    {
      title: "Detail Media Galeri",
      description:
        "Mengambil metadata media berdasarkan uploadId termasuk daftar job dan Karakter Tersimpan yang merujuknya serta status ketersediaannya.",
      inputSchema: getMediaItemInputSchema,
      outputSchema: mcpMediaItemOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.galleryItem, result => mcpMediaItemOutputSchema.parse(redactValue(result)), "Detail media tidak dapat diambil."),
  );

  server.registerTool(
    "trash_media",
    {
      title: "Pindahkan ke Sampah atau Pulihkan Media",
      description:
        "Memindahkan media ke Sampah atau memulihkannya kembali ke Galeri secara reversibel tanpa menghapus berkas permanen.",
      inputSchema: trashMediaInputSchema,
      outputSchema: mcpTrashMediaOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.galleryTrash, result => mcpTrashMediaOutputSchema.parse(result), "Status Sampah media gagal diubah."),
  );

  // ---------- Saved Characters ----------

  server.registerTool(
    "list_saved_characters",
    {
      title: "Daftar Karakter Tersimpan",
      description:
        "Mengambil daftar Karakter Tersimpan beserta identitas beku, prompt Base/Sheet, dan referensi media asalnya.",
      inputSchema: listSavedCharactersInputSchema,
      outputSchema: mcpSavedCharacterListOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.charactersList, result => mcpSavedCharacterListOutputSchema.parse(redactValue(result)), "Daftar Karakter Tersimpan gagal dimuat."),
  );

  server.registerTool(
    "get_saved_character",
    {
      title: "Ambil Karakter Tersimpan",
      description: "Mengambil detail satu Karakter Tersimpan berdasarkan characterId.",
      inputSchema: getSavedCharacterInputSchema,
      outputSchema: mcpSavedCharacterOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.characterGet, result => mcpSavedCharacterOutputSchema.parse(redactValue(result)), "Karakter Tersimpan tidak ditemukan."),
  );

  server.registerTool(
    "save_character",
    {
      title: "Simpan Karakter dari Job",
      description:
        "Menyimpan hasil job Karakter yang sudah selesai menjadi entri Karakter Tersimpan baru agar bisa dipakai ulang di Composer atau Reverse.",
      inputSchema: saveCharacterInputSchema,
      outputSchema: mcpSavedCharacterOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    invoke(WORKSPACE_MCP_PATHS.characterSave, result => mcpSavedCharacterOutputSchema.parse(redactValue(result)), "Karakter gagal disimpan."),
  );

  server.registerTool(
    "rename_saved_character",
    {
      title: "Ubah Nama Karakter Tersimpan",
      description: "Mengganti nama tampilan Karakter Tersimpan tanpa mengubah identitas bekunya.",
      inputSchema: renameSavedCharacterInputSchema,
      outputSchema: mcpSavedCharacterOutputSchema,
      annotations: edit,
    },
    invoke(WORKSPACE_MCP_PATHS.characterRename, result => mcpSavedCharacterOutputSchema.parse(redactValue(result)), "Nama Karakter Tersimpan gagal diubah."),
  );

  // ---------- Read-only Runner & Settings + Vision Test ----------

  server.registerTool(
    "list_runners",
    {
      title: "Daftar Runner & Model",
      description:
        "Melihat daftar runner CLI dan koneksi API beserta status instalasi, daftar model, dan hasil uji vision (baca-saja, tanpa path lokal).",
      inputSchema: listRunnersInputSchema,
      outputSchema: mcpRunnerListOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.runnersList, result => mcpRunnerListOutputSchema.parse(redactValue(result)), "Daftar runner gagal dimuat."),
  );

  server.registerTool(
    "get_settings",
    {
      title: "Ringkasan Pengaturan (Baca-Saja)",
      description:
        "Membaca daftar koneksi API tersamarkan, kesiapan ffmpeg, status Generate gambar Codex, dan status yt-dlp tanpa mengubah pengaturan.",
      inputSchema: getSettingsInputSchema,
      outputSchema: mcpSettingsOutputSchema,
      annotations: read,
    },
    invoke(WORKSPACE_MCP_PATHS.settingsOverview, result => mcpSettingsOutputSchema.parse(redactValue(result)), "Pengaturan gagal dimuat."),
  );

  server.registerTool(
    "test_runner_vision",
    {
      title: "Uji Vision Runner",
      description:
        "Menjalankan tes kemampuan vision pada pasangan runner/koneksi dan model tertentu lalu menyimpan status lolos atau gagalnya.",
      inputSchema: runnerSelectionSchema,
      outputSchema: mcpVisionStatusOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    invoke(WORKSPACE_MCP_PATHS.visionTest, result => mcpVisionStatusOutputSchema.parse(redactValue(result)), "Uji vision runner gagal dijalankan."),
  );

  // ---------- Media Preview & Export ----------

  server.registerTool(
    "preview_media",
    {
      title: "Pratinjau Media",
      description:
        "Mengambil pratinjau gambar (WebP ≤1280 px) atau metadata media dari Galeri melalui handler biner MCP atau lookup backend.",
      inputSchema: previewMediaInputSchema,
      outputSchema: mcpMediaPreviewOutputSchema,
      annotations: read,
    },
    async (args, context) => {
      const variant = args.variant ?? "preview";
      try {
        if (media) {
          const raw = asRecord(await media("preview", { uploadId: args.uploadId, variant }, context.mcpReq.signal));
          const img = extractBase64Image(raw);
          const structured = mcpMediaPreviewOutputSchema.parse({
            uploadId: typeof raw.uploadId === "string" ? raw.uploadId : args.uploadId,
            variant: raw.variant === "original" || raw.variant === "preview" ? raw.variant : variant,
            ...(typeof raw.fileName === "string"
              ? { fileName: redactSensitiveText(raw.fileName) }
              : typeof raw.name === "string"
                ? { fileName: redactSensitiveText(raw.name) }
                : {}),
            mimeType: img?.mimeType ?? (typeof raw.mimeType === "string" ? raw.mimeType : "application/octet-stream"),
            ...(typeof raw.size === "number" ? { size: raw.size } : {}),
            ...(typeof raw.width === "number" ? { width: raw.width } : {}),
            ...(typeof raw.height === "number" ? { height: raw.height } : {}),
            hasImageContent: Boolean(img),
            ...(raw.upload ? { upload: mcpUploadOutputSchema.parse(redactValue(raw.upload)) } : {}),
          });
          if (img) {
            return {
              content: [
                { type: "image" as const, data: img.data, mimeType: img.mimeType },
                { type: "text" as const, text: JSON.stringify(structured) },
              ],
              structuredContent: structured,
            };
          }
          return toolSuccess(structured);
        }

        const lookup = mcpMediaLookupOutputSchema.parse(
          redactValue(await call(WORKSPACE_MCP_PATHS.mediaLookup, { uploadId: args.uploadId, variant }, context.mcpReq.signal)),
        );
        const structured = mcpMediaPreviewOutputSchema.parse({
          uploadId: lookup.uploadId,
          variant: lookup.variant,
          fileName: lookup.fileName,
          mimeType: lookup.mimeType,
          size: lookup.size,
          ...(lookup.width !== undefined ? { width: lookup.width } : {}),
          ...(lookup.height !== undefined ? { height: lookup.height } : {}),
          hasImageContent: false,
          upload: lookup.upload,
        });
        return toolSuccess(structured);
      } catch (error) {
        return toolError(error, "Pratinjau media gagal diambil.");
      }
    },
  );

  server.registerTool(
    "export_media",
    {
      title: "Ekspor Media ke Path Lokal",
      description:
        "Menyalin media dari Galeri (asli atau pratinjau) ke path lokal absolut tujuan melalui transport biner terautentikasi.",
      inputSchema: exportMediaInputSchema,
      outputSchema: mcpMediaExportOutputSchema,
      annotations: edit,
    },
    async (args, context) => {
      if (!isAbsoluteLocalPath(args.destination)) {
        return toolError(new Error("Path tujuan ekspor harus berupa path absolut lokal."), "Path tujuan tidak valid.");
      }
      if (!media) {
        return toolError(
          new Error("Ekspor media memerlukan handler biner MCP pada transport aktif."),
          "Ekspor media tidak tersedia.",
        );
      }
      const variant = args.variant ?? "original";
      try {
        const raw = asRecord(
          await media("export", {
            uploadId: args.uploadId,
            variant,
            destination: args.destination,
          }, context.mcpReq.signal),
        );
        const structured = mcpMediaExportOutputSchema.parse({
          exported: typeof raw.exported === "boolean" ? raw.exported : typeof raw.ok === "boolean" ? raw.ok : true,
          uploadId: typeof raw.uploadId === "string" ? raw.uploadId : args.uploadId,
          variant: raw.variant === "original" || raw.variant === "preview" ? raw.variant : variant,
          ...(typeof raw.fileName === "string"
            ? { fileName: redactSensitiveText(raw.fileName) }
            : typeof raw.name === "string"
              ? { fileName: redactSensitiveText(raw.name) }
              : {}),
          ...(typeof raw.mimeType === "string" ? { mimeType: raw.mimeType } : {}),
          ...(typeof raw.size === "number" ? { size: raw.size } : {}),
        });
        return toolSuccess(structured);
      } catch (error) {
        return toolError(error, "Media gagal diekspor.");
      }
    },
  );
}
