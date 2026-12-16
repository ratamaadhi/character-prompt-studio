import { useCallback, useEffect, useMemo, useState } from "react";
import type { OverlayPart } from "@/components/reverse/image-parts-overlay";
import { useLocale } from "@/lib/locale";
import { reverseParts } from "@/server/api";
import type { Job, ReversePart, ReversePartId, ReversePartSetting, ReversePartsResult } from "@/server/contract";

export type DisplayPart = ReversePart & { defaultText?: string; placeholder?: string };
export type EffectiveReversePart = DisplayPart & { setting: ReversePartSetting };

export function isPartChanged(part: DisplayPart, setting: ReversePartSetting): boolean {
  return setting.mode !== part.defaultMode || (setting.mode === "custom" && setting.text !== part.defaultText);
}

function localizePartLabel(part: ReversePart, t: (id: string, en: string) => string): string {
  if (part.id === "subject") return t("Subjek", "Subject");
  if (part.id === "scene") return t("Latar", "Scene");
  if (part.id === "direction") return t("Arahan global", "Global direction");
  if (part.group === "element" && part.kind) {
    const suffix = part.label.match(/\s+(\d+)$/)?.[1];
    const kindLabel =
      part.kind === "panel"
        ? "Panel"
        : part.kind === "prop"
          ? t("Properti", "Prop")
          : part.kind === "figure"
            ? t("Figur", "Figure")
            : part.kind === "scenery"
              ? t("Elemen latar", "Scenery element")
              : t("Grafis", "Graphic");
    return suffix ? `${kindLabel} ${suffix}` : kindLabel;
  }
  if (part.group === "text") {
    if (part.label === "Judul" || part.label === "Headline") return t("Judul", "Headline");
    if (part.label === "Teks" || part.label === "Text") return t("Teks", "Text");
    if (part.label === "Merek" || part.label === "Brand") return t("Merek", "Brand");
  }
  return part.label;
}

/**
 * Loads Reverse parts once per completed job and derives live part settings + overlay
 * regions from `job.input.options.parts` without refetching after every mode change.
 */
export function useReverseParts(job: Job | null) {
  const { locale, t } = useLocale();
  const activeJobId =
    job && job.menu === "reverse" && job.status === "done" && !job.result?.refusal ? job.id : undefined;

  const [data, setData] = useState<ReversePartsResult | null>(null);
  const [loadedJobId, setLoadedJobId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [rawLoadError, setRawLoadError] = useState<{ message?: string } | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const reload = useCallback(() => {
    setReloadSeq((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!activeJobId) {
      setData(null);
      setLoadedJobId(undefined);
      setLoading(false);
      setRawLoadError(null);
      return;
    }

    let alive = true;
    setLoading(true);
    setRawLoadError(null);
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
        setRawLoadError(e instanceof Error && e.message ? { message: e.message } : {});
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
        label: localizePartLabel(p, t),
        defaultMode: defaultSetting.mode,
        defaultText: defaultSetting.text,
        setting: currentSettingsMap[p.id] ?? defaultSetting,
      };
    });
  }, [currentData, currentSettingsMap, job, locale]);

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

  const loadError = activeJobId && loadedJobId === activeJobId && rawLoadError
    ? (rawLoadError.message ?? t("Daftar bagian tidak bisa dimuat.", "Could not load parts list."))
    : null;

  return {
    data: currentData,
    loading: !!activeJobId && (loading || loadedJobId !== activeJobId),
    loadError,
    reload,
    effectiveParts,
    overlayParts,
    hasOverlay,
    anyOverlayChanged,
  };
}
