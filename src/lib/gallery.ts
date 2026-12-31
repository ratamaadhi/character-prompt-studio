import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import type { MediaGroup } from "@/lib/media-groups";
import type { GalleryItem } from "@/server/contract";

export type GallerySort = "lastUsed" | "created";
/** "generated": images the app made with Generate (D22). */
export type GalleryKindFilter = "all" | "image" | "video" | "generated";

/** "none": images in no group. Any choice but "all" leaves videos out (D50). */
export type GalleryGroupFilter = "all" | MediaGroup | "none";
export type GalleryFilters = { kind: GalleryKindFilter; group: GalleryGroupFilter };
export const NO_FILTERS: GalleryFilters = { kind: "all", group: "all" };

export function matchesKind(item: GalleryItem, kind: GalleryKindFilter): boolean {
  if (kind === "generated") return item.origin?.kind === "generated";
  return kind === "all" || item.kind === kind;
}

export function matchesGroup(item: GalleryItem, group: GalleryGroupFilter): boolean {
  if (group === "all") return true;
  if (item.kind !== "image") return false;
  return group === "none" ? item.groups.length === 0 : item.groups.includes(group);
}

export function filterAndSortGalleryItems(
  items: readonly GalleryItem[],
  { query, kind = "all", group = "all", sort }: { query: string; kind?: GalleryKindFilter; group?: GalleryGroupFilter; sort: GallerySort },
): GalleryItem[] {
  const term = query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (!matchesKind(item, kind) || !matchesGroup(item, group)) return false;
    if (term && !item.name.toLowerCase().includes(term)) return false;
    return true;
  });

  return filtered.sort((a, b) => {
    if (sort === "created") {
      const byCreated = (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
      if (byCreated !== 0) return byCreated;
      return (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? "");
    }
    const byUsed = (b.lastUsedAt ?? b.createdAt ?? "").localeCompare(a.lastUsedAt ?? a.createdAt ?? "");
    if (byUsed !== 0) return byUsed;
    return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
  });
}

/** Computes the next selected index for grid arrow/Home/End navigation, or null if unhandled. */
export function nextGalleryIndex(current: number, key: string, count: number, columns: number): number | null {
  if (count <= 0) return null;
  const cols = Math.max(1, Math.floor(columns));

  if (current < 0 || current >= count) {
    if (key === "ArrowRight" || key === "ArrowDown" || key === "Home") return 0;
    if (key === "ArrowLeft" || key === "ArrowUp" || key === "End") return count - 1;
    return null;
  }

  switch (key) {
    case "ArrowRight":
      return Math.min(count - 1, current + 1);
    case "ArrowLeft":
      return Math.max(0, current - 1);
    case "ArrowDown":
      return Math.min(count - 1, current + cols);
    case "ArrowUp":
      return Math.max(0, current - cols);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function countGridColumns(gridEl: HTMLElement | null): number {
  if (!gridEl || typeof window === "undefined") return 1;
  const tracks = getComputedStyle(gridEl).gridTemplateColumns.trim();
  if (!tracks || tracks === "none") return 1;
  return Math.max(1, tracks.split(/\s+/).filter(Boolean).length);
}

export function formatResolution(width?: number, height?: number): string | undefined {
  return width && height ? `${width} × ${height}` : undefined;
}

export function formatMediaDuration(seconds?: number, locale: Locale = DEFAULT_LOCALE): string | undefined {
  if (seconds === undefined) return undefined;
  const rounded = Math.round(seconds);
  return translate(locale, `${rounded} dtk`, `${rounded}s`);
}
