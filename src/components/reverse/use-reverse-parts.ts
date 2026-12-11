import { useCallback, useEffect, useMemo, useState } from "react";
import type { OverlayPart } from "@/components/reverse/image-parts-overlay";
import { reverseParts } from "@/server/api";
import type { Job, ReversePart, ReversePartId, ReversePartSetting, ReversePartsResult } from "@/server/contract";

export type DisplayPart = ReversePart & { defaultText?: string; placeholder?: string };
export type EffectiveReversePart = DisplayPart & { setting: ReversePartSetting };

export function isPartChanged(part: DisplayPart, setting: ReversePartSetting): boolean {
  return setting.mode !== part.defaultMode || (setting.mode === "custom" && setting.text !== part.defaultText);
}

/**
 * Loads Reverse parts once per completed job and derives live part settings + overlay
 * regions from `job.input.options.parts` without refetching after every mode change.
 */
export function useReverseParts(job: Job | null) {
  const activeJobId =
    job && job.menu === "reverse" && job.status === "done" && !job.result?.refusal ? job.id : undefined;

  const [data, setData] = useState<ReversePartsResult | null>(null);
  const [loadedJobId, setLoadedJobId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const reload = useCallback(() => {
    setReloadSeq((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!activeJobId) {
      setData(null);
      setLoadedJobId(undefined);
      setLoading(false);
      setLoadError(null);
      return;
    }

    let alive = true;
    setLoading(true);
    setLoadError(null);
    void reverseParts({ data: { jobId: activeJobId } }).then(
      (res) => {
        if (!alive) return;
        setData(res);
        setLoadedJobId(activeJobId);
        setLoading(false);
      },
      (e) => {
        if (!alive) return;
        setData(null);
        setLoadedJobId(activeJobId);
        setLoadError(e instanceof Error ? e.message : "Daftar bagian tidak bisa dimuat.");
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [activeJobId, reloadSeq]);

  const currentData = activeJobId && loadedJobId === activeJobId ? data : null;

  const currentSettingsMap = useMemo<Partial<Record<ReversePartId, ReversePartSetting>>>(
    () => (job?.input.menu === "reverse" ? (job.input.options.parts ?? {}) : {}),
    [job],
  );

  const effectiveParts = useMemo<EffectiveReversePart[]>(() => {
    if (!currentData || !job || job.input.menu !== "reverse") return [];
    const identity = job.input.savedIdentity;
    return currentData.parts.map((p) => {
      const defaultSetting: ReversePartSetting =
        p.id === "subject" && identity
          ? { mode: "custom", text: identity }
          : { mode: p.defaultMode };
      return {
        ...p,
        defaultMode: defaultSetting.mode,
        defaultText: defaultSetting.text,
        setting: currentSettingsMap[p.id] ?? defaultSetting,
      };
    });
  }, [currentData, currentSettingsMap, job]);

  const overlayParts = useMemo<OverlayPart[]>(
    () =>
      effectiveParts.map((p) => ({
        id: p.id,
        label: p.label,
        ...(p.original.trim() ? { description: p.original } : {}),
        ...(p.regions ? { regions: p.regions } : {}),
        changed: isPartChanged(p, p.setting),
      })),
    [effectiveParts],
  );

  const hasOverlay = !!currentData?.overlay && overlayParts.some((p) => (p.regions?.length ?? 0) > 0);
  const anyOverlayChanged = useMemo(
    () => overlayParts.some((p) => p.changed && (p.regions?.length ?? 0) > 0),
    [overlayParts],
  );

  return {
    data: currentData,
    loading: !!activeJobId && (loading || loadedJobId !== activeJobId),
    loadError: activeJobId && loadedJobId === activeJobId ? loadError : null,
    reload,
    effectiveParts,
    overlayParts,
    hasOverlay,
    anyOverlayChanged,
  };
}
