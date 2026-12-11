import { useEffect, useMemo, useRef, useState } from "react";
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
}: {
  upload: Upload;
  parts: OverlayPart[];
  selectedPartId: ReversePartId | null;
  hoveredPartId: ReversePartId | null;
  onSelectPart: (partId: ReversePartId) => void;
  onHoverPart: (partId: ReversePartId, hovering: boolean) => void;
  onClearSelection?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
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
  const anyChanged = useMemo(() => parts.some((p) => p.changed && (p.boxes?.length ?? 0) > 0), [parts]);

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

  const activePartId = activePillRegion?.partId ?? null;

  return (
    <section
      aria-label="Gambar referensi interaktif"
      className="flex flex-col gap-3 rounded-[18px] bg-card p-4 @3xl:sticky @3xl:top-20"
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-bold">Gambar referensi</h2>
        <p className="text-xs text-pretty text-muted-foreground">
          Arahkan ke bagian untuk melihat label, klik untuk mengedit.
        </p>
      </div>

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
        className="relative flex max-h-[60dvh] w-full items-center justify-center overflow-hidden rounded-[14px] bg-frame @3xl:max-h-[calc(100dvh-14rem)]"
      >
        {imgError ? (
          <p role="status" className="px-4 text-center text-xs text-muted-foreground">
            Gambar referensi tidak bisa ditampilkan.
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
                    const ariaLabel = `Pilih ${region.label}${region.location ? ` (${region.location})` : ""}${region.changed ? " — diubah" : ""}`;

                    return (
                      <button
                        key={region.key}
                        type="button"
                        aria-label={ariaLabel}
                        aria-pressed={selectedPartId === region.partId}
                        onClick={() => onSelectPart(region.partId)}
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
                          "pointer-events-auto absolute cursor-pointer rounded-[8px] transition-[border-color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-sodium focus-visible:ring-offset-1 focus-visible:ring-offset-black/75",
                          isPrimaryActive
                            ? region.changed
                              ? "border-2 border-sodium bg-sodium/15 shadow-[0_0_0_1px_rgb(0_0_0/0.6),0_2px_10px_rgb(0_0_0/0.3)]"
                              : "border-2 border-white bg-white/12 shadow-[0_0_0_1px_rgb(0_0_0/0.6),0_2px_10px_rgb(0_0_0/0.3)]"
                            : isSecondarySelected
                              ? region.changed
                                ? "border-[1.5px] border-sodium bg-sodium/12 shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
                                : "border-[1.5px] border-white/75 bg-white/8 shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
                              : region.changed
                                ? "border-[1.5px] border-sodium/85 bg-sodium/10 shadow-[0_0_0_1px_rgb(0_0_0/0.35)]"
                                : "border border-transparent",
                        )}
                      />
                    );
                  })}
                </div>

                {activePillRegion && (() => {
                  const pos = getPillPosition(activePillRegion.box);
                  const rightPct = 100 - (activePillRegion.leftPct + activePillRegion.widthPct);
                  const bottomPct = 100 - activePillRegion.topPct;
                  const topEdgePct = activePillRegion.topPct + activePillRegion.heightPct;
                  const pillStyle: React.CSSProperties = {
                    ...(pos.horizontal === "start"
                      ? { left: `${activePillRegion.leftPct}%` }
                      : { right: `${rightPct}%` }),
                    ...(pos.vertical === "above"
                      ? { bottom: `${bottomPct}%`, marginBottom: "6px" }
                      : pos.vertical === "below"
                        ? { top: `${topEdgePct}%`, marginTop: "6px" }
                        : {
                            top: `${activePillRegion.topPct}%`,
                            marginTop: "6px",
                            ...(pos.horizontal === "start" ? { marginLeft: "6px" } : { marginRight: "6px" }),
                          }),
                  };

                  return (
                    <div
                      aria-hidden
                      style={pillStyle}
                      className="pointer-events-none absolute z-20 flex max-w-[calc(100%-12px)] items-center gap-1.5 rounded-full bg-[#121212]/90 px-2.5 py-1 text-[11px] leading-none font-semibold whitespace-nowrap text-white shadow-md backdrop-blur-[2px]"
                    >
                      {activePillRegion.changed && (
                        <span className="size-1.5 shrink-0 rounded-full bg-sodium" />
                      )}
                      <span className="truncate">{activePillRegion.label}</span>
                    </div>
                  );
                })()}
              </div>
            )}
          </>
        )}
      </div>

      {anyChanged && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="size-2 shrink-0 rounded-full border border-sodium bg-sodium/25" aria-hidden />
          <span>Garis kuning menandakan bagian yang diubah.</span>
        </p>
      )}
    </section>
  );
}
