import { useEffect } from "react";
import { toast } from "sonner";
import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import { evictUploadFromDrafts } from "@/lib/menu-draft";
import { setUploadsTrashed } from "@/server/api";
import type { GalleryItem } from "@/server/contract";

const EVENT = "prompt-studio:gallery-changed";

export function notifyGalleryChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function useGalleryChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);
}

/** Move media items to or from Sampah/Trash right away, then offer Undo via toast. */
export async function trashGalleryItems(
  items: Pick<GalleryItem, "id" | "name">[],
  trashed: boolean,
  locale: Locale = DEFAULT_LOCALE,
): Promise<string[]> {
  const verb = trashed
    ? translate(locale, "dipindahkan ke Sampah", "moved to Trash")
    : translate(locale, "dipulihkan", "restored");
  const apply = async (ids: string[], value: boolean) => {
    const changed = await setUploadsTrashed({ data: { ids, trashed: value } });
    if (value && changed.length > 0) evictUploadFromDrafts(changed);
    notifyGalleryChanged();
    return changed;
  };
  try {
    const changed = await apply(items.map((item) => item.id), trashed);
    if (changed.length === 0) return [];
    const only = changed.length === 1 ? items.find((item) => item.id === changed[0]) : undefined;
    const subject = only ? only.name : translate(locale, `${changed.length} media`, `${changed.length} items`);
    toast.success(`${subject} ${verb}.`, {
      action: {
        label: translate(locale, "Urungkan", "Undo"),
        onClick: () => void apply(changed, !trashed).catch(() => toast.error(translate(locale, "Gagal mengurungkan.", "Could not undo."))),
      },
    });
    return changed;
  } catch (e) {
    const fallback = trashed
      ? translate(locale, "Media gagal dipindahkan ke Sampah.", "Could not move media to Trash.")
      : translate(locale, "Media gagal dipulihkan.", "Could not restore media.");
    toast.error(e instanceof Error ? e.message : fallback);
    return [];
  }
}
