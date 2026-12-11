import type { ReverseBox, ReversePartId, ReverseRegion } from "@/server/contract";

export interface ContainedImageRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface OverlayRegion {
  key: string;
  partId: ReversePartId;
  label: string;
  description?: string | undefined;
  location: string | undefined;
  changed: boolean;
  nearFullFrame: boolean;
  box: ReverseBox;
  area: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  zIndex: number;
}

export interface OverlayPartInput {
  id: ReversePartId;
  label: string;
  description?: string | undefined;
  regions?: ReverseRegion[];
  changed: boolean;
}

export interface PillPosition {
  vertical: "above" | "below" | "inside-top";
  horizontal: "start" | "end";
}

/**
 * Compute the rendered image rectangle inside an `object-fit: contain` container
 * as percentages of the container box, so overlay regions stay aligned with the
 * painted image regardless of container aspect ratio or letterboxing.
 */
export function getContainedImageRect(
  boxWidth: number,
  boxHeight: number,
  naturalWidth: number,
  naturalHeight: number,
): ContainedImageRect {
  if (boxWidth <= 0 || boxHeight <= 0 || naturalWidth <= 0 || naturalHeight <= 0) {
    return { leftPct: 0, topPct: 0, widthPct: 100, heightPct: 100 };
  }
  const boxRatio = boxWidth / boxHeight;
  const imgRatio = naturalWidth / naturalHeight;
  if (imgRatio > boxRatio) {
    const renderedHeight = boxWidth / imgRatio;
    const top = (boxHeight - renderedHeight) / 2;
    return {
      leftPct: 0,
      topPct: (top / boxHeight) * 100,
      widthPct: 100,
      heightPct: (renderedHeight / boxHeight) * 100,
    };
  }
  const renderedWidth = boxHeight * imgRatio;
  const left = (boxWidth - renderedWidth) / 2;
  return {
    leftPct: (left / boxWidth) * 100,
    topPct: 0,
    widthPct: (renderedWidth / boxWidth) * 100,
    heightPct: 100,
  };
}

/** Clamp a normalized 0–1000 box and reject invalid or zero-area coordinates. */
export function normalizeBox(box: ReverseBox): ReverseBox | null {
  if (box.length !== 4 || !box.every(Number.isFinite)) return null;
  const x0 = Math.max(0, Math.min(1000, box[0]));
  const y0 = Math.max(0, Math.min(1000, box[1]));
  const x1 = Math.max(0, Math.min(1000, box[2]));
  const y1 = Math.max(0, Math.min(1000, box[3]));
  if (x1 <= x0 || y1 <= y0) return null;
  return [x0, y0, x1, y1];
}

/** Whether a box covers almost the entire 0–1000 frame and should sit beneath interior regions. */
export function isNearFullFrameBox(width: number, height: number): boolean {
  return width * height >= 800_000 || (width >= 900 && height >= 900);
}

/**
 * Flatten parts into clickable regions in logical part order (for keyboard Tab order),
 * while assigning `zIndex` inversely by box area so the smallest box under the pointer
 * always wins hit-testing, and near-full-frame boxes sit below all others.
 */
export function buildOverlayRegions(parts: OverlayPartInput[]): OverlayRegion[] {
  const entries: Array<Omit<OverlayRegion, "zIndex"> & { order: number }> = [];
  let order = 0;

  for (const part of parts) {
    if (!part.regions?.length) continue;
    for (let i = 0; i < part.regions.length; i++) {
      const normalized = normalizeBox(part.regions[i]!.box);
      if (!normalized) continue;
      const [x0, y0, x1, y1] = normalized;
      const width = x1 - x0;
      const height = y1 - y0;
      entries.push({
        key: `${part.id}:${i}`,
        partId: part.id,
        label: part.label,
        ...(part.description ? { description: part.description } : {}),
        location: part.regions[i]!.location || undefined,
        changed: part.changed,
        nearFullFrame: isNearFullFrameBox(width, height),
        box: normalized,
        area: width * height,
        leftPct: (x0 / 1000) * 100,
        topPct: (y0 / 1000) * 100,
        widthPct: (width / 1000) * 100,
        heightPct: (height / 1000) * 100,
        order: order++,
      });
    }
  }

  // Near-full-frame regions sit lowest; otherwise largest area gets lowest zIndex and smallest gets highest.
  const ranked = [...entries].sort((a, b) => {
    if (a.nearFullFrame !== b.nearFullFrame) return a.nearFullFrame ? -1 : 1;
    if (b.area !== a.area) return b.area - a.area;
    return a.order - b.order;
  });

  const zIndexByKey = new Map<string, number>();
  ranked.forEach((entry, index) => {
    zIndexByKey.set(entry.key, index + 1);
  });

  return entries.map(({ order: _order, ...region }) => ({ ...region, zIndex: zIndexByKey.get(region.key) ?? 1 }));
}

/** Place a measured pill within the image, using rendered pixel dimensions. */
export function getPillPosition(box: ReverseBox, width: number, height: number, pillWidth: number, pillHeight: number): { left: number; top: number } {
  const [x0, y0, , y1] = box;
  const gap = 6;
  const leftEdge = x0 * width / 1000;
  const topEdge = y0 * height / 1000;
  const bottomEdge = y1 * height / 1000;
  const left = Math.max(0, Math.min(leftEdge, width - pillWidth));
  const preferredTop = topEdge >= pillHeight + gap ? topEdge - pillHeight - gap : bottomEdge + pillHeight + gap <= height ? bottomEdge + gap : topEdge + gap;
  return { left, top: Math.max(0, Math.min(preferredTop, height - pillHeight)) };
}
