import { translate, type Locale } from "../core/locale.ts";
import type { GalleryItem } from "@/server/contract";

export function uploadRefReason(usedBy: GalleryItem["usedBy"], locale: Locale = "id"): string | null {
  if (usedBy.jobs[0]) {
    const job = String(usedBy.jobs[0].number).padStart(3, "0");
    return translate(locale, `Dipakai di JOB ${job}`, `Used in JOB ${job}`);
  }
  if (usedBy.characters[0]) {
    const { name } = usedBy.characters[0];
    return translate(locale, `Dipakai oleh Karakter Tersimpan ${name}`, `Used by saved character ${name}`);
  }
  return null;
}
