import { useCallback, useEffect, useRef, useState } from "react";
import { listGallery } from "@/server/api";
import type { GalleryItem } from "@/server/contract";
import { useGalleryChanged } from "@/lib/media-trash";

export function useGallery(trashed: boolean) {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      const result = await listGallery({ data: { trashed } });
      if (current === request.current) { setItems(result); setError(null); }
    } catch (e) {
      if (current === request.current) setError(e instanceof Error ? e.message : `${trashed ? "Sampah" : "Galeri"} gagal dimuat.`);
    }
  }, [trashed]);
  useEffect(() => { void load(); return () => { request.current++; }; }, [load]);
  useGalleryChanged(load);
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
