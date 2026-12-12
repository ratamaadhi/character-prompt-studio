import type { GalleryItem } from "@/server/contract";

export function uploadRefReason(usedBy: GalleryItem["usedBy"]): string | null {
  if (usedBy.jobs.length) return `Dipakai di JOB ${String(usedBy.jobs[0]!.number).padStart(3, "0")}`;
  if (usedBy.characters.length) return `Dipakai oleh Karakter Tersimpan ${usedBy.characters[0]!.name}`;
  return null;
}
