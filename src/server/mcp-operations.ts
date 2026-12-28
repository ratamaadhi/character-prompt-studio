import { IMAGE_ENGINES } from "../core/runner/imagegen-availability.ts";
import * as z from "zod";
import { DEFAULT_LOCALE, type Locale } from "../core/locale.ts";
import { sheetVariants } from "../core/prompt/character.ts";
import { defaultMappings, isOutfitPhoto, STEP_PANELS, type Preset as ComposerPreset } from "../core/prompt/composer.ts";
import { attachmentGuideFor, motionSpeedOptions, styleOptions as motionStyleOptions } from "../core/prompt/motion.ts";
import { frameRatios, IMAGE_RATIOS } from "../core/prompt/ratio.ts";
import { replaceableOptions } from "../core/prompt/reverse.ts";
import { styles } from "../core/prompt/shared.ts";
import { composerPanelMedia, namesPoseGuide } from "../lib/job-media.ts";
import type { RunnerId } from "../core/runner/types.ts";
import type {
  GenerationStatus,
  Job,
  JobError,
  JobInput,
  JobStatus,
  Menu,
  StartJobRequest,
  Upload,
} from "./contract.ts";

export interface McpJobBackend {
  upload(filePath: string): Promise<Upload>;
  start(request: StartJobRequest, requestId?: string): Promise<{ jobId: string }>;
  get(jobId: string): Promise<Job>;
  cancel(jobId: string): Promise<Job>;
  getLocale?(): Promise<Locale> | Locale;
}

const runnerIds = [
  "claude-code",
  "codex",
  "opencode",
  "antigravity",
  "openai-compatible",
] as const satisfies readonly RunnerId[];

const menus = ["character", "composer", "motion", "reverse"] as const satisfies readonly Menu[];
const jobStatuses = ["running", "done", "failed", "cancelled"] as const satisfies readonly JobStatus[];
const composerPresets = ["matching", "outfit", "background", "pose"] as const satisfies readonly ComposerPreset[];
const composerImageLabels = ["@image_1", "@image_2", "@image_3", "@image_4"] as const;
const generationStatuses = [
  "queued",
  "running",
  "done",
  "failed",
  "cancelled",
] as const satisfies readonly GenerationStatus[];
const jobErrorKinds = [
  "unavailable",
  "auth",
  "timeout",
  "aborted",
  "quota",
  "runner-failed",
  "refused",
  "invalid-output",
  "media",
  "input",
] as const satisfies readonly JobError["kind"][];
const imageMimeTypes = ["image/png", "image/jpeg", "image/webp"] as const;
const composerSlotKeys = ["identity", "outfit", "pose", "background", "light"] as const;

const nonEmptyString = (message: string) => z.string().trim().min(1, message);

export function isAbsoluteLocalPath(filePath: string): boolean {
  return filePath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(filePath) || filePath.startsWith("\\\\");
}

// ---------- Input schemas ----------

export const uploadMediaInputSchema = z.strictObject({
  filePath: nonEmptyString("Path file lokal absolut wajib diisi.")
    .refine(isAbsoluteLocalPath, "Path file harus berupa path absolut lokal.")
    .describe("Path absolut lokal ke file gambar (PNG/JPEG/WebP) atau video (MP4/MOV, maks 15 detik)."),
});

export const runnerSelectionSchema = z
  .strictObject({
    runnerId: z.enum(runnerIds).describe("ID runner analisis yang digunakan."),
    connectionId: nonEmptyString("connectionId tidak boleh kosong.")
      .optional()
      .describe("ID koneksi API kompatibel OpenAI (wajib jika runnerId adalah openai-compatible)."),
    accountId: nonEmptyString("accountId tidak boleh kosong.")
      .optional()
      .describe("ID akun Codex atau Antigravity yang disimpan app, dari daftar runner; abaikan untuk memakai login sistem."),
    model: z
      .string()
      .optional()
      .describe("ID model dalam penamaan runner; kosong atau abaikan untuk memakai model bawaan runner."),
  })
  .superRefine((value, ctx) => {
    if (value.runnerId === "openai-compatible" && !value.connectionId) {
      ctx.addIssue({
        code: "custom",
        path: ["connectionId"],
        message: "connectionId wajib diisi untuk runner openai-compatible.",
      });
    }
    if (value.runnerId !== "openai-compatible" && value.connectionId !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["connectionId"],
        message: "connectionId hanya digunakan untuk runner openai-compatible.",
      });
    }
  });

export const characterOptionsSchema = z.strictObject({
  notes: z.string().optional().describe("Permintaan pengguna untuk karakter; diutamakan di atas foto (mis. ganti baju, latar, atau pose)."),
  style: z.enum(styles).optional().describe("Preset kamera dan gaya untuk prompt Base."),
  ratio: z.enum(IMAGE_RATIOS).optional().describe("Rasio output di prompt Base (bawaan auto: tidak disebut)."),
  sheetRatio: z.enum(IMAGE_RATIOS).optional().describe("Rasio output di prompt Sheet (bawaan auto: mengikuti layout; hewan: tidak disebut)."),
  sheetVariant: z.enum(sheetVariants).optional().describe("Tata letak sheet untuk karakter manusia: 4-panel (lengkap), 3-panel (turnaround + close-up wajah), photo-style (depan + close-up)."),
  intensity: z.literal([0, 1, 2, 3]).optional().describe("Bentuk tubuh subjek perempuan: 0 mengikuti foto, 1–3 makin berlekuk (bawaan 2). Pakaian selalu mengikuti foto."),
  sheetAsIdentityAnchor: z
    .boolean()
    .optional()
    .describe("Gunakan outfit netral pada sheet sebagai anchor identitas."),
  applyFilterSwaps: z
    .boolean()
    .optional()
    .describe("Ganti kata yang berpotensi memicu filter keamanan Google Flow."),
  tailoringWording: z
    .boolean()
    .optional()
    .describe("Gunakan istilah jahit untuk bentuk tubuh pada level intensitas 3."),
});

export const characterJobInputSchema = z.strictObject({
  menu: z.literal("character").describe("Menu Karakter untuk menghasilkan prompt Base dan Sheet."),
  uploadId: nonEmptyString("uploadId foto karakter wajib diisi.").describe("ID media foto karakter hasil upload_media."),
  options: characterOptionsSchema.optional().describe("Opsi tambahan analisis Karakter."),
});

export const composerImageLabelSchema = z.enum(composerImageLabels);

export const labeledUploadSchema = z.strictObject({
  label: composerImageLabelSchema.describe("Label lampiran berurutan mulai dari @image_1."),
  uploadId: nonEmptyString("uploadId gambar wajib diisi.").describe("ID media gambar hasil upload_media."),
});

export const composerMappingSchema = z.strictObject({
  identity: composerImageLabelSchema.describe("Label gambar sumber identitas subjek."),
  outfit: composerImageLabelSchema
    .nullable()
    .optional()
    .describe("Label gambar sumber outfit (null atau kosong mengikuti identity)."),
  pose: composerImageLabelSchema
    .nullable()
    .optional()
    .describe("Label gambar sumber pose (null atau kosong mengikuti identity)."),
  background: composerImageLabelSchema
    .nullable()
    .optional()
    .describe("Label gambar sumber latar (null atau kosong mengikuti identity)."),
  light: composerImageLabelSchema
    .nullable()
    .optional()
    .describe("Label gambar sumber cahaya dan color grade (null atau kosong mengikuti identity)."),
});

export const composerJobInputSchema = z
  .strictObject({
    menu: z.literal("composer").describe("Menu Composer untuk menggabungkan identitas, outfit, pose, latar, dan cahaya."),
    images: z
      .array(labeledUploadSchema)
      .min(1, "Minimal 1 gambar diperlukan untuk Composer.")
      .max(4, "Maksimal 4 gambar untuk Composer.")
      .describe("Daftar gambar referensi berurutan dari @image_1 hingga @image_4."),
    preset: z.enum(composerPresets).describe("Preset pemetaan Composer (matching, outfit, background, atau pose)."),
    mapping: composerMappingSchema
      .optional()
      .describe("Pemetaan slot ke label gambar; bila kosong mengikuti pemetaan bawaan preset."),
    savedCharacterId: nonEmptyString("savedCharacterId tidak boleh kosong.")
      .optional()
      .describe("ID Karakter Tersimpan sebagai identitas beku."),
    notes: z.string().optional().describe("Catatan tambahan untuk Composer."),
    variants: z.literal([1, 2, 3, 4]).optional().describe("Jumlah varian prompt (1–4)."),
    style: z.enum(styles).optional().describe("Gaya gambar. raw-mobile: latar dan cahaya dari foto; studio-clean: latar abu-abu polos dan softbox, foto background dan light tidak dipakai; cinematic dan editorial: latar dari foto, cahaya diatur gaya."),
    ratio: z.enum(frameRatios).optional().describe("Rasio output di setiap prompt (bawaan 9:16)."),
    separateOutfit: z.boolean().optional().describe(`Pisahkan outfit dari orang yang memakainya, agar wajah dan tubuhnya tidak terbawa. Hasilnya dua tahap: generate panel ${STEP_PANELS.outfit} (foto outfit) dulu, lalu panel varian, yang otomatis memakai foto outfit terbaru. Agar pose lebih mirip, generate juga panel ${STEP_PANELS.pose} (panduan pose, opsional) sebelum panel varian; teks panel varian ikut berubah setelah panduan jadi. Hanya berlaku bila outfit berasal dari gambar selain identity.`),
  })
  .superRefine((value, ctx) => {
    value.images.forEach((img, index) => {
      const expected = `@image_${index + 1}`;
      if (img.label !== expected) {
        ctx.addIssue({
          code: "custom",
          path: ["images", index, "label"],
          message: `Gambar ke-${index + 1} harus berlabel ${expected}, bukan ${img.label}.`,
        });
      }
    });

    const labels = new Set<string>(value.images.map((img) => img.label));
    const mapping = value.mapping ?? defaultMappings[value.preset];
    for (const slot of composerSlotKeys) {
      const target = mapping[slot] ?? mapping.identity;
      if (!labels.has(target)) {
        ctx.addIssue({
          code: "custom",
          path: value.mapping ? ["mapping", slot] : ["preset"],
          message: `Pemetaan slot "${slot}" merujuk ke ${target} yang tidak ada dalam daftar gambar.`,
        });
      }
    }
  });

export const motionSceneSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("same-as-image").describe("Pertahankan latar dari foto anchor."),
  }),
  z.strictObject({
    mode: z.literal("new-scene").describe("Gunakan deskripsi latar baru."),
    description: nonEmptyString("Deskripsi latar baru wajib diisi.").describe("Deskripsi latar baru yang diinginkan."),
  }),
]);

export const motionOptionsSchema = z.strictObject({
  notes: z.string().optional().describe("Catatan tambahan untuk analisis gerak."),
  variants: z.literal([1, 2, 3, 4]).optional().describe("Jumlah varian prompt (1–4)."),
  style: z.enum(motionStyleOptions).optional().describe("Preset gaya visual Motion."),
  scene: motionSceneSchema.optional().describe("Pengaturan latar untuk video hasil."),
  motionSpeed: z.enum(motionSpeedOptions).optional().describe("Tempo gerak video referensi."),
});

export const motionJobInputSchema = z.strictObject({
  menu: z.literal("motion").describe("Menu Motion untuk menggabungkan foto anchor karakter dan video referensi."),
  photoUploadId: nonEmptyString("photoUploadId foto karakter wajib diisi.").describe("ID media foto karakter anchor."),
  videoUploadId: nonEmptyString("videoUploadId video referensi wajib diisi.").describe(
    "ID media video referensi (maksimal 15 detik).",
  ),
  options: motionOptionsSchema.optional().describe("Opsi tambahan analisis Motion."),
});

export const reverseOptionsSchema = z.strictObject({
  replace: z
    .array(z.enum(replaceableOptions))
    .optional()
    .describe("Bagian yang otomatis memakai placeholder pada Template gaya."),
  ownBrand: z
    .boolean()
    .optional()
    .describe("Aktifkan bila merek pada gambar adalah aset milik sendiri agar tetap dipertahankan."),
  notes: z.string().optional().describe("Arahan untuk Template gaya."),
  agentNotes: z.string().optional().describe("Arahan khusus untuk agent selama analisis (tidak masuk prompt)."),
});

export const reverseJobInputSchema = z.strictObject({
  menu: z
    .literal("reverse")
    .describe("Menu Reverse untuk membalik satu gambar referensi menjadi prompt Replika dan Template gaya."),
  uploadId: nonEmptyString("uploadId gambar referensi wajib diisi.").describe("ID media gambar referensi hasil upload_media."),
  savedCharacterId: nonEmptyString("savedCharacterId tidak boleh kosong.")
    .optional()
    .describe("ID Karakter Tersimpan untuk mengisi subjek pada Template gaya."),
  options: reverseOptionsSchema.optional().describe("Opsi tambahan analisis Reverse."),
});

export const jobInputSchema = z.discriminatedUnion("menu", [
  characterJobInputSchema,
  composerJobInputSchema,
  motionJobInputSchema,
  reverseJobInputSchema,
]);

export const startJobInputSchema = z.strictObject({
  runner: runnerSelectionSchema.describe("Pilihan runner dan model untuk menjalankan analisis."),
  input: jobInputSchema.describe("Konfigurasi input spesifik menu (character, composer, motion, atau reverse)."),
  requestId: nonEmptyString("requestId tidak boleh kosong.")
    .optional()
    .describe("ID permintaan opsional untuk idempotensi saat pengulangan panggilan."),
});

export const jobIdInputSchema = z.strictObject({
  jobId: nonEmptyString("ID job wajib diisi.").describe("ID job yang dituju."),
});

export type UploadMediaInput = z.infer<typeof uploadMediaInputSchema>;
export type StartJobToolInput = z.infer<typeof startJobInputSchema>;
export type JobIdInput = z.infer<typeof jobIdInputSchema>;

// ---------- Output schemas & explicit safe projections ----------

export const mcpUploadOriginSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("generated"),
    jobId: z.string(),
    panelIndex: z.number(),
    engine: z.enum(IMAGE_ENGINES).optional().describe("Mesin yang membuat gambar; kosong berarti Codex."),
  }),
  z.object({
    kind: z.literal("url"),
    url: z.string(),
    startSeconds: z.number().optional(),
    frameSeconds: z.number().optional(),
  }),
]);

export const mcpUploadOutputSchema = z.object({
  id: z.string(),
  kind: z.enum(["image", "video"]),
  name: z.string(),
  sha256: z.string().optional(),
  createdAt: z.string().optional(),
  lastUsedAt: z.string().optional(),
  trashedAt: z.string().optional(),
  deletedAt: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  durationSeconds: z.number().optional(),
  origin: mcpUploadOriginSchema.optional(),
});

export const mcpStartJobOutputSchema = z.object({
  jobId: z.string(),
});

export const mcpPanelSchema = z.object({
  index: z.number(),
  text: z.string(),
  edited: z.boolean(),
  copiedAt: z.string().optional(),
  copiedHash: z.string().optional(),
});

export const mcpAttachmentSchema = z.object({
  order: z.number(),
  label: z.string(),
  kind: z.enum(["image", "video"]),
  uploadId: z.string().optional(),
  name: z.string().optional(),
  mimeType: z.enum(imageMimeTypes).optional(),
});

export const mcpJobRunnerSchema = z.object({
  runnerId: z.enum(runnerIds),
  label: z.string(),
  connectionId: z.string().optional(),
  accountId: z.string().optional(),
  model: z.string().optional(),
});

export const mcpJobErrorSchema = z.object({
  kind: z.enum(jobErrorKinds),
  message: z.string(),
});

export const mcpJobUsageSchema = z.object({
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  reasoningTokens: z.number().optional(),
  cacheReadTokens: z.number().optional(),
  cacheWriteTokens: z.number().optional(),
});

export const mcpGenerationAttachmentSchema = z.object({
  order: z.number(),
  name: z.string(),
});

export const mcpGenerationSchema = z.object({
  id: z.string(),
  jobId: z.string(),
  panelIndex: z.number(),
  status: z.enum(generationStatuses),
  ratio: z.enum(IMAGE_RATIOS),
  createdAt: z.string(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  durationMs: z.number().optional(),
  uploadId: z.string().optional(),
  image: mcpUploadOutputSchema.optional(),
  error: z.string().optional(),
  sent: z.object({
    prompt: z.string(),
    attachments: z.array(mcpGenerationAttachmentSchema),
  }),
  codexVersion: z.string().optional(),
  model: z.string().optional(),
});

export const mcpJobOutputSchema = z.object({
  id: z.string(),
  number: z.number(),
  name: z.string().optional(),
  menu: z.enum(menus),
  status: z.enum(jobStatuses),
  createdAt: z.string(),
  finishedAt: z.string().optional(),
  runner: mcpJobRunnerSchema,
  uploads: z.array(mcpUploadOutputSchema),
  prompts: z.array(z.string()),
  panels: z.array(mcpPanelSchema),
  attachments: z.array(mcpAttachmentSchema),
  attachmentGuide: z.array(z.string()),
  warnings: z.array(z.string()),
  policySwaps: z.array(z.string()),
  refusal: z.string().nullable(),
  rawEdited: z.boolean(),
  usage: mcpJobUsageSchema.optional(),
  durationMs: z.number().optional(),
  attempts: z.number().optional(),
  error: mcpJobErrorSchema.optional(),
  generations: z.array(mcpGenerationSchema).optional(),
});

export type McpUploadView = z.infer<typeof mcpUploadOutputSchema>;
export type McpStartJobResult = z.infer<typeof mcpStartJobOutputSchema>;
export type McpJobView = z.infer<typeof mcpJobOutputSchema>;
type McpAttachmentView = z.infer<typeof mcpAttachmentSchema>;

export function toStartJobRequest({ runner, input }: StartJobToolInput): StartJobRequest {
  switch (input.menu) {
    case "composer": return { runner, input: { ...input, mapping: input.mapping ?? defaultMappings[input.preset] } };
    case "character": return { runner, input: { ...input, options: input.options ?? {} } };
    case "motion": return { runner, input: { ...input, options: input.options ?? {} } };
    case "reverse": return { runner, input: { ...input, options: input.options ?? {} } };
  }
}

export function projectUpload(upload: Upload): McpUploadView {
  return mcpUploadOutputSchema.parse(upload);
}

function resolveAttachmentUploadId(job: Job, label: string): string | undefined {
  const { input } = job;
  if (input.menu === "character" || input.menu === "reverse") {
    return label === "@image_1" ? input.uploadId : undefined;
  }
  if (input.menu === "composer") return composerPanelMedia(job, 0).find((media) => media.label === label)?.uploadId;
  if (label === "@image_1") return input.photoUploadId;
  if (label === "@video_1") return input.videoUploadId;
  return undefined;
}

function projectAttachments(job: Job): McpAttachmentView[] {
  if (job.status !== "done" || !job.result || job.result.refusal != null) return [];
  if (job.input.menu === "motion") {
    const { photoUploadId, videoUploadId } = job.input;
    const photo = job.uploads.find((upload) => upload.id === photoUploadId);
    const video = job.uploads.find((upload) => upload.id === videoUploadId);
    return [
      {
        order: 1,
        label: "@image_1",
        kind: "image",
        uploadId: photoUploadId,
        ...(photo?.name !== undefined ? { name: photo.name } : {}),
      },
      {
        order: 2,
        label: "@video_1",
        kind: "video",
        uploadId: videoUploadId,
        ...(video?.name !== undefined ? { name: video.name } : {}),
      },
    ];
  }

  const guide = namesPoseGuide(job, 0) ? job.result.poseGuide : undefined;
  const guideUploadId = guide && resolveAttachmentUploadId(job, guide.label);
  const attachments: McpAttachmentView[] = job.result.attachments.map((attachment) => {
    const uploadId = resolveAttachmentUploadId(job, attachment.label);
    // The stored image is the photo with the wearer; the final prompts send the outfit photo instead (D37).
    if (job.input.menu === "composer" && isOutfitPhoto(job.input, attachment.from)) {
      return { order: attachment.order, label: attachment.label, kind: "image" as const, ...(uploadId !== undefined ? { uploadId } : {}) };
    }
    return {
      order: attachment.order,
      label: attachment.label,
      kind: "image" as const,
      ...(uploadId !== undefined ? { uploadId } : {}),
      ...(attachment.name !== undefined ? { name: attachment.name } : {}),
      mimeType: attachment.image.mimeType,
    };
  });
  return guide ? [...attachments, { order: attachments.length + 1, label: guide.label, kind: "image", ...(guideUploadId ? { uploadId: guideUploadId } : {}) }] : attachments;
}

function projectAttachmentGuide(job: Job, locale: Locale = DEFAULT_LOCALE): string[] {
  if (
    job.input.menu === "motion" &&
    job.result &&
    ((job.status === "done" && job.result.refusal == null) || Boolean(job.result.attachmentGuide?.length))
  ) {
    const { photoUploadId, videoUploadId } = job.input;
    const photo = job.uploads.find((upload) => upload.id === photoUploadId);
    const video = job.uploads.find((upload) => upload.id === videoUploadId);
    const photoName = photo?.name ?? job.result.attachments.find((attachment) => attachment.label === "@image_1")?.name;
    const videoName = video?.name ?? job.result.attachments.find((attachment) => attachment.label === "@video_1")?.name;
    return attachmentGuideFor(photoUploadId ? { photoName } : null, videoName, locale);
  }
  if (job.result?.attachmentGuide?.length) {
    return [...job.result.attachmentGuide];
  }
  return [];
}

/** The output schema strips internal fields, including fields nested in older stored jobs. */
export function projectJob(job: Job, locale: Locale = DEFAULT_LOCALE): McpJobView {
  const panels = job.panels ?? [];
  return mcpJobOutputSchema.parse({
    ...job,
    uploads: job.uploads ?? [],
    prompts: panels.length ? panels.map(panel => panel.text) : job.result?.prompts ?? [],
    panels,
    attachments: projectAttachments(job),
    attachmentGuide: projectAttachmentGuide(job, locale),
    warnings: job.result?.warnings ?? [],
    policySwaps: job.result?.policySwaps ?? [],
    refusal: job.result?.refusal ?? null,
    rawEdited: job.rawEdited ?? false,
  });
}
