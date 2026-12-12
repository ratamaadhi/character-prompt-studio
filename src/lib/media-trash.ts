import { useEffect } from "react";
import { toast } from "sonner";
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

/** Move media items to or from Sampah right away, then offer "Urungkan" via toast. */
export async function trashGalleryItems(items: Pick<GalleryItem, "id" | "name">[], trashed: boolean): Promise<string[]> {
  const verb = trashed ? "dipindahkan ke Sampah" : "dipulihkan";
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
    toast.success(`${only ? only.name : `${changed.length} media`} ${verb}.`, {
      action: {
        label: "Urungkan",
        onClick: () => void apply(changed, !trashed).catch(() => toast.error("Gagal mengurungkan.")),
      },
    });
    return changed;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : `Media gagal ${verb}.`);
    return [];
  }
}
