import { translate, type Locale } from "../core/locale.ts";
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

/** Why this job cannot be analysed or sent to an image model again; null when all its media exist (D32). */
export function deletedMediaReason(job: Pick<Job, "input" | "uploads">, locale: Locale): string | null {
  const deleted = new Set(job.uploads.filter((u) => u.deletedAt).map((u) => u.id));
  const labels = inputMedia(job.input).filter((m) => deleted.has(m.uploadId)).map((m) => m.label).join(", ");
  return labels ? translate(locale, `Media ${labels} sudah dihapus.`, `Media ${labels} was deleted.`) : null;
}
