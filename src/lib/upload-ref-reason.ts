import { translate, type Locale } from "../core/locale.ts";
import type { GalleryItem } from "../server/contract.ts";

type UsedBy = GalleryItem["usedBy"];

const jobLabel = (number: number) => `JOB ${String(number).padStart(3, "0")}`;

/** Why media in Sampah cannot be deleted for good yet (D32); null when it can. */
export function uploadRefReason(usedBy: UsedBy, locale: Locale = "id"): string | null {
  if (usedBy.characters[0]) {
    const { name } = usedBy.characters[0];
    return translate(locale, `Dipakai oleh Karakter Tersimpan ${name}`, `Used by saved character ${name}`);
  }
  const busy = usedBy.jobs.find((job) => job.busy);
  return busy ? translate(locale, `Sedang dipakai ${jobLabel(busy.number)}`, `In use by ${jobLabel(busy.number)}`) : null;
}

const MAX_LISTED = 5;

/** Warns which jobs will show these media as deleted; null when no job uses them. */
export function affectedJobsText(items: { usedBy: Pick<UsedBy, "jobs"> }[], locale: Locale = "id"): string | null {
  const used = items.filter((item) => item.usedBy.jobs.length > 0);
  const numbers = [...new Set(used.flatMap((item) => item.usedBy.jobs.map((job) => job.number)))].sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const extra = numbers.length - MAX_LISTED;
  const listed = numbers.slice(0, MAX_LISTED).map(jobLabel).join(", ") + (extra > 0 ? translate(locale, `, dan ${extra} job lain`, `, and ${extra} more`) : "");
  return items.length === 1
    ? translate(locale, `Dipakai di ${listed}. Jika dihapus permanen, media ini akan ditandai dihapus di sana.`, `Used in ${listed}. If permanently deleted, it will be marked as deleted there.`)
    : translate(locale, `${used.length} media dipakai di ${listed} dan akan ditandai dihapus di sana.`, `${used.length} of them ${used.length === 1 ? "is" : "are"} used in ${listed} and will be marked as deleted there.`);
}
