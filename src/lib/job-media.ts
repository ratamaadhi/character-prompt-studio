import { translate, type Locale } from "../core/locale.ts";
import { isOutfitPhoto, isStepPanel, separatesOutfit, STEP_PANELS, type Step } from "../core/prompt/composer.ts";
import { attachmentGuideFor } from "../core/prompt/motion.ts";
import type { Job, JobInput, Upload } from "../server/contract.ts";

/** The labels and uploads a job was started with, in order. */
export function inputMedia(input: JobInput): { label: string; uploadId: string }[] {
  switch (input.menu) {
    case "composer":
      return input.images;
    case "motion":
      return [{ label: "@image_1", uploadId: input.photoUploadId }, { label: "@video_1", uploadId: input.videoUploadId }];
    default:
      return [{ label: "@image_1", uploadId: input.uploadId }];
  }
}

/** A job's upload that can still fill an input slot; a permanently deleted one leaves the slot empty. */
export function usableUpload(job: Pick<Job, "uploads">, uploadId: string | undefined): Upload | undefined {
  return job.uploads.find((u) => u.id === uploadId && !u.deletedAt);
}

/** What an attachment tile shows for an upload. */
export function attachmentMedia(upload: Upload | undefined): { url?: string; name?: string; deleted?: true } {
  return upload ? { url: upload.url, name: upload.name, ...(upload.deletedAt ? { deleted: true as const } : {}) } : {};
}

/** What a Motion job uses in Flow, in order: the video being edited, then the photo added to it (D49). */
export function motionMedia(job: Pick<Job, "input" | "uploads" | "result">) {
  if (job.input.menu !== "motion") return [];
  const { photoUploadId, videoUploadId } = job.input;
  const media = (order: number, label: "@video_1" | "@image_1", kind: "video" | "image", uploadId: string) => {
    const upload = job.uploads.find((u) => u.id === uploadId);
    return { order, label, kind, uploadId, upload, name: upload?.name ?? job.result?.attachments.find((a) => a.label === label)?.name };
  };
  return [media(1, "@video_1", "video", videoUploadId), media(2, "@image_1", "image", photoUploadId)];
}

/** Flow steps for a Motion job in the active language, whichever language it was made in. */
export function motionGuide(job: Pick<Job, "input" | "uploads" | "result">, locale: Locale): string[] {
  const [video, photo] = motionMedia(job);
  return attachmentGuideFor(photo?.uploadId ? { photoName: photo.name } : null, video?.name, locale);
}

/** Why this job cannot be analysed or sent to an image model again; null when all its media exist (D32). */
export function deletedMediaReason(job: Pick<Job, "input" | "uploads">, locale: Locale): string | null {
  const deleted = new Set(job.uploads.filter((u) => u.deletedAt).map((u) => u.id));
  const labels = inputMedia(job.input).filter((m) => deleted.has(m.uploadId)).map((m) => m.label).join(", ");
  return labels ? deletedMedia(labels, locale) : null;
}

type PanelJob = Pick<Job, "input" | "uploads" | "result" | "generations" | "stepPhotos" | "panels">;

/** Images this job generated for one step that are still in Galeri, oldest first (D37). */
export function generatedStepPhotos(job: Pick<Job, "generations">, step: Step): { upload: Upload; requestedAt: string }[] {
  return (job.generations ?? []).flatMap((g) =>
    g.panelIndex === STEP_PANELS[step] && g.status === "done" && g.image && !g.image.trashedAt && !g.image.deletedAt ? [{ upload: g.image, requestedAt: g.createdAt }] : [],
  );
}

/** The outfit photo or pose guide Composer's final prompts use: the user's pick, or an image requested after it. */
export function stepPhoto(job: Omit<PanelJob, "panels">, step: Step): Upload | undefined {
  const pick = job.stepPhotos?.[step];
  const latest = generatedStepPhotos(job, step).at(-1);
  if (!pick || (latest && latest.requestedAt > pick.chosenAt)) return latest?.upload;
  if (pick.uploadId === null) return undefined;
  const binned = job.generations?.some((g) => g.image?.id === pick.uploadId && g.image.trashedAt);
  return (binned ? undefined : usableUpload(job, pick.uploadId)) ?? latest?.upload;
}

/** Final prompts follow the pose guide: they name it while there is one, and describe the pose in words otherwise. Edited text stays. */
export function withPosePrompts(job: Job): Job {
  const guide = job.result?.poseGuide;
  if (!guide) return job;
  const prompts = stepPhoto(job, "pose") ? guide.prompts : job.result!.prompts;
  return { ...job, panels: job.panels.map((panel) => panel.edited || isStepPanel(panel.index) ? panel : { ...panel, text: prompts[panel.index] ?? panel.text }) };
}

/** Whether this final prompt names the pose guide, so the guide goes with it. */
export function namesPoseGuide(job: Pick<Job, "result" | "panels">, panelIndex: number): boolean {
  const label = job.result?.poseGuide?.label;
  return !!label && !isStepPanel(panelIndex) && !!job.panels.find((panel) => panel.index === panelIndex)?.text.includes(label);
}

export interface PanelMedia { label: string; uploadId?: string | undefined; upload?: Upload | undefined; name?: string | undefined }

/** Whether the prompts number their images differently from the input slots, because some are not sent. */
export function renumbersImages(job: Pick<Job, "result">): boolean {
  return !!job.result?.attachments.some(({ label, from }) => from && from !== label);
}

/** Images sent with one Composer prompt, in Flow order. Only the outfit photo and pose guide can still be missing. */
export function composerPanelMedia(job: PanelJob, panelIndex: number): PanelMedia[] {
  if (job.input.menu !== "composer") return [];
  const { input } = job;
  const { images, mapping } = input;
  const media = (label: string, source: string | null | undefined, name?: string): PanelMedia => {
    const uploadId = images.find((image) => image.label === source)?.uploadId;
    const upload = job.uploads.find((u) => u.id === uploadId);
    return { label, uploadId, upload, name: name ?? upload?.name };
  };
  const made = (label: string, step: Step): PanelMedia => {
    const upload = stepPhoto(job, step);
    return { label, uploadId: upload?.id, upload, name: upload?.name };
  };
  if (panelIndex === STEP_PANELS.outfit) return [media("@image_1", mapping.outfit)];
  if (panelIndex === STEP_PANELS.pose) return [media("@image_1", mapping.pose)];
  return [
    ...(job.result?.attachments ?? []).toSorted((a, b) => a.order - b.order).map(({ label, from, name }) =>
      isOutfitPhoto(input, from) ? made(label, "outfit") : media(label, from ?? label, name),
    ),
    ...(namesPoseGuide(job, panelIndex) ? [made(job.result!.poseGuide!.label, "pose")] : []),
  ];
}

/** Why a prompt cannot be sent to an image model; null when its images are all there. */
export function panelMediaReason(job: PanelJob, panelIndex: number, locale: Locale): string | null {
  if (job.input.menu === "reverse" && panelIndex !== 2) return null;
  if (job.input.menu !== "composer") return deletedMediaReason(job, locale);
  const missing = missingStepPhoto(job, panelIndex, locale);
  if (missing) return missing;
  const labels = composerPanelMedia(job, panelIndex).filter((m) => m.upload?.deletedAt).map((m) => m.label).join(", ");
  return labels ? deletedMedia(labels, locale) : null;
}

/** Why a final Composer prompt has to wait for an earlier step; null when it does not. */
export function missingStepPhoto(job: PanelJob, panelIndex: number, locale: Locale): string | null {
  if (job.input.menu !== "composer" || isStepPanel(panelIndex) || !separatesOutfit(job.input)) return null;
  if (!stepPhoto(job, "outfit")) return translate(locale, "Buat atau pilih foto outfit dulu.", "Create or choose an outfit photo first.");
  if (!namesPoseGuide(job, panelIndex) || stepPhoto(job, "pose")) return null;
  const label = job.result!.poseGuide!.label;
  return translate(locale, `Prompt ini menyebut panduan pose ${label}, tetapi panduannya tidak ada. Pilih panduan pose atau hapus ${label} dari teks.`, `This prompt names the pose guide ${label}, but there is none. Choose a pose guide or remove ${label} from the text.`);
}

function deletedMedia(labels: string, locale: Locale): string {
  return translate(locale, `Media ${labels} sudah dihapus.`, `Media ${labels} was deleted.`);
}
