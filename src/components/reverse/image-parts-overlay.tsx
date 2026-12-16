import { ZoomInIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ImagePreviewContent } from "@/components/workspace/image-preview";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import type { ReversePartId, Upload } from "@/server/contract";
import {
  buildOverlayRegions,
  getContainedImageRect,
  getPillPosition,
  type OverlayPartInput,
} from "./overlay-geometry";

export type OverlayPart = OverlayPartInput;

export function ReverseImageOverlay({
  upload,
  parts,
  selectedPartId,
  hoveredPartId,
  onSelectPart,
  onHoverPart,
  onClearSelection,
  label = "@image_1",
  replaceable = false,
  busy = false,
}: {
  upload: Upload;
  parts: OverlayPart[];
  selectedPartId: ReversePartId | null;
  hoveredPartId: ReversePartId | null;
  onSelectPart: (partId: ReversePartId, keyboard: boolean) => void;
  onHoverPart: (partId: ReversePartId, hovering: boolean) => void;
  onClearSelection?: () => void;
  label?: string;
  replaceable?: boolean;
  busy?: boolean;
}) {
  const { t } = useLocale();
  const containerRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const [pillSize, setPillSize] = useState({ width: 0, height: 0 });
  const imgRef = useRef<HTMLImageElement>(null);

  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(() =>
    upload.width && upload.height ? { width: upload.width, height: upload.height } : null,
  );
  const [boxSize, setBoxSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [imgError, setImgError] = useState(false);

  const [hoveredBoxKey, setHoveredBoxKey] = useState<string | null>(null);
  const [keyboardFocusedBoxKey, setKeyboardFocusedBoxKey] = useState<string | null>(null);

  useEffect(() => {
    setNaturalSize(upload.width && upload.height ? { width: upload.width, height: upload.height } : null);
    setImgError(false);
    setHoveredBoxKey(null);
    setKeyboardFocusedBoxKey(null);
  }, [upload.id, upload.url, upload.width, upload.height]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setBoxSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [naturalSize, imgError]);

  const regions = useMemo(() => buildOverlayRegions(parts), [parts]);

  const containedRect = useMemo(
    () =>
      getContainedImageRect(
        boxSize.width,
        boxSize.height,
        naturalSize?.width ?? 0,
        naturalSize?.height ?? 0,
      ),
    [boxSize.height, boxSize.width, naturalSize],
  );

  const regionByKey = useMemo(() => new Map(regions.map((r) => [r.key, r])), [regions]);

  // Active pill priority: hovered box -> keyboard-focused box -> hovered panel row -> selected part.
  const activePillRegion = useMemo(() => {
    if (hoveredBoxKey) {
      const r = regionByKey.get(hoveredBoxKey);
      if (r) return r;
    }
    if (keyboardFocusedBoxKey) {
      const r = regionByKey.get(keyboardFocusedBoxKey);
      if (r) return r;
    }
    if (hoveredPartId) {
      const r = regions.find((item) => item.partId === hoveredPartId);
      if (r) return r;
    }
    if (selectedPartId) {
      const r = regions.find((item) => item.partId === selectedPartId);
      if (r) return r;
    }
    return null;
  }, [hoveredBoxKey, hoveredPartId, keyboardFocusedBoxKey, regionByKey, regions, selectedPartId]);

  useLayoutEffect(() => {
    const el = pillRef.current;
    if (!el) return;
    const measure = () => setPillSize({width: el.offsetWidth, height: el.offsetHeight});
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activePillRegion?.key, activePillRegion?.description, activePillRegion?.changed]);

  const activePartId = activePillRegion?.partId ?? null;

  return (
    <div
      role="region"
      aria-label={t("Gambar referensi interaktif", "Interactive reference image")}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) onClearSelection?.(); }}
      className="relative w-full rounded-[inherit]"
    >
      <div
        ref={containerRef}
        onClick={(e) => {
          if (e.target === e.currentTarget || e.target === imgRef.current) {
            onClearSelection?.();
          }
        }}
        style={{
          aspectRatio: naturalSize ? `${naturalSize.width} / ${naturalSize.height}` : "4 / 5",
        }}
        className="group/overlay relative flex max-h-[50dvh] w-full items-center justify-center overflow-hidden rounded-[inherit] bg-chip"
      >
        {imgError ? (
          <p role="status" className="px-4 text-center text-xs text-muted-foreground">
            {t("Gambar referensi tidak bisa ditampilkan.", "Reference image could not be displayed.")}
          </p>
        ) : (
          <>
            <img
              ref={imgRef}
              src={upload.url}
              alt={upload.name}
              draggable={false}
              onLoad={(e) => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth > 0 && naturalHeight > 0) {
                  setNaturalSize((prev) =>
                    prev && prev.width === naturalWidth && prev.height === naturalHeight
                      ? prev
                      : { width: naturalWidth, height: naturalHeight },
                  );
                }
              }}
              onError={() => setImgError(true)}
              className="block size-full object-contain select-none"
            />

            {regions.length > 0 && (
              <div
                className="pointer-events-none absolute"
                style={{
                  left: `${containedRect.leftPct}%`,
                  top: `${containedRect.topPct}%`,
                  width: `${containedRect.widthPct}%`,
                  height: `${containedRect.heightPct}%`,
                }}
              >
                <div className="relative z-10 size-full">
                  {regions.map((region) => {
                    const isPrimaryActive = activePartId === region.partId;
                    const isSecondarySelected = selectedPartId === region.partId && !isPrimaryActive;
                    const isSelected = selectedPartId === region.partId;
                    const insetClass = region.nearFullFrame || (region.widthPct >= 95 && region.heightPct >= 95) ? "inset-[6px]" : "inset-0";
                    const ariaLabel = `${t("Pilih", "Select")} ${region.label}${region.description ? `: ${region.description}` : ""}${region.location ? ` (${region.location})` : ""}${region.changed ? t(" — diubah", " — modified") : ""}`;

                    return (
                      <button
                        key={region.key}
                        type="button"
                        aria-label={ariaLabel}
                        aria-pressed={isSelected}
                        onClick={(event) => {
                          if (region.nearFullFrame && isSelected) {
                            onClearSelection?.();
                            return;
                          }
                          onSelectPart(region.partId, event.detail === 0);
                        }}
                        onMouseEnter={() => {
                          setHoveredBoxKey(region.key);
                          onHoverPart(region.partId, true);
                        }}
                        onMouseLeave={() => {
                          setHoveredBoxKey((cur) => (cur === region.key ? null : cur));
                          onHoverPart(region.partId, false);
                        }}
                        onFocus={(e) => {
                          if (e.currentTarget.matches(":focus-visible")) {
                            setKeyboardFocusedBoxKey(region.key);
                          }
                        }}
                        onBlur={() => {
                          setKeyboardFocusedBoxKey((cur) => (cur === region.key ? null : cur));
                        }}
                        style={{
                          left: `${region.leftPct}%`,
                          top: `${region.topPct}%`,
                          width: `${region.widthPct}%`,
                          height: `${region.heightPct}%`,
                          zIndex: region.zIndex,
                        }}
                        className={cn(
                          "pointer-events-auto absolute cursor-pointer rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-1 focus-visible:ring-offset-black/75",
                        )}
                      >
                        {region.changed ? (
                          <>
                            <span
                              aria-hidden
                              className={cn(
                                "pointer-events-none absolute rounded-[8px] transition-[border-color,background-color,box-shadow] duration-150",
                                insetClass,
                                isPrimaryActive
                                  ? "border-2 border-black/80 bg-white/12 shadow-[0_2px_10px_rgb(0_0_0/0.3)]"
                                  : isSecondarySelected
                                    ? "border-[1.5px] border-black/75 bg-white/8"
                                    : "border-[1.5px] border-black/75",
                              )}
                            />
                            <span
                              aria-hidden
                              className={cn(
                                "pointer-events-none absolute rounded-[8px] border-dashed transition-[border-color] duration-150",
                                insetClass,
                                isPrimaryActive ? "border-2 border-white" : "border-[1.5px] border-white/95",
                              )}
                            />
                          </>
                        ) : (
                          <span
                            aria-hidden
                            className={cn(
                              "pointer-events-none absolute rounded-[8px] transition-[border-color,background-color,box-shadow] duration-150",
                              insetClass,
                              isPrimaryActive
                                ? "border-2 border-white bg-white/12 shadow-[0_0_0_1px_rgb(0_0_0/0.6),0_2px_10px_rgb(0_0_0/0.3)]"
                                : isSecondarySelected
                                  ? "border-[1.5px] border-white/75 bg-white/8 shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
                                  : "border border-white/35 shadow-[0_0_0_1px_rgb(0_0_0/0.35)] group-hover/overlay:border-white/60 group-hover/overlay:shadow-[0_0_0_1px_rgb(0_0_0/0.45)] group-focus-within/overlay:border-white/60 group-focus-within/overlay:shadow-[0_0_0_1px_rgb(0_0_0/0.45)]",
                            )}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {activePillRegion && (() => {
                  const width = boxSize.width * containedRect.widthPct / 100;
                  const height = boxSize.height * containedRect.heightPct / 100;
                  const pos = getPillPosition(activePillRegion.box, width, height, pillSize.width, pillSize.height);
                  const pillStyle: React.CSSProperties = { left: pos.left, top: pos.top };

                  return (
                    <div
                      ref={pillRef}
                      aria-hidden
                      style={pillStyle}
                      className="pointer-events-none absolute z-20 flex max-w-[min(calc(100%-12px),260px)] items-center gap-1.5 rounded-full bg-[#121212]/90 px-2.5 py-1 text-[11px] leading-none font-semibold whitespace-nowrap text-white shadow-[0_4px_12px_rgb(0_0_0/0.35)] backdrop-blur-[2px]"
                    >
                      {activePillRegion.changed && (
                        <span className="shrink-0 font-normal text-white/70">{t("diubah ·", "modified ·")}</span>
                      )}
                      <span className="truncate">{activePillRegion.description?.trim() || activePillRegion.label}</span>
                    </div>
                  );
                })()}
              </div>
            )}
          </>
        )}
      </div>

      {!imgError && (
        <Dialog.Root>
          <Dialog.Trigger asChild>
            <button
              type="button"
              aria-label={t(`Pratinjau ${label}`, `Preview ${label}`)}
              onClick={(e) => e.stopPropagation()}
              className="absolute right-1.5 bottom-1.5 z-30 grid size-7 place-items-center rounded-full bg-card/90 text-foreground opacity-80 shadow-[0_2px_8px_rgb(0_0_0/0.28)] outline-none transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/60 [@media(hover:none)]:opacity-100"
            >
              <ZoomInIcon className="size-3.5" />
            </button>
          </Dialog.Trigger>
          <ImagePreviewContent src={upload.url} name={upload.name} label={label} replaceable={replaceable} busy={busy} />
        </Dialog.Root>
      )}
    </div>
  );
}
