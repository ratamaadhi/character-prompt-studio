import { useCallback, useEffect, useRef, useState } from "react";
import { listGallery } from "@/server/api";
import type { GalleryItem } from "@/server/contract";
import { useLocale } from "@/lib/locale";
import { useGalleryChanged } from "@/lib/media-trash";

export function useGallery(trashed: boolean) {
  const { t } = useLocale();
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [rawError, setRawError] = useState<{ message?: string } | null>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      const result = await listGallery({ data: { trashed } });
      if (current === request.current) { setItems(result); setRawError(null); }
    } catch (e) {
      if (current === request.current) setRawError(e instanceof Error && e.message ? { message: e.message } : {});
    }
  }, [trashed]);
  useEffect(() => { void load(); return () => { request.current++; }; }, [load]);
  useGalleryChanged(load);
  const error = rawError
    ? (rawError.message ?? (trashed
      ? t("Sampah gagal dimuat.", "Could not load Trash.")
      : t("Galeri gagal dimuat.", "Could not load Gallery.")))
    : null;
  return { items, error, load };
}

export function useGalleryAction() {
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const run = async (action: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    try { await action(); } finally { active.current = false; setBusy(false); }
  };
  return { busy, run };
}
