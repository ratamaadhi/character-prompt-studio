import { describe, expect, it } from "vitest";
import type { GalleryItem } from "@/server/contract";
import { filterAndSortGalleryItems, formatMediaDuration, formatResolution, nextGalleryIndex } from "./gallery";

function makeItem(overrides: Partial<GalleryItem> & Pick<GalleryItem, "id" | "name">): GalleryItem {
  return {
    kind: "image",
    url: `/api/media/${overrides.id}`,
    createdAt: "2026-12-01T10:00:00.000Z",
    lastUsedAt: "2026-12-01T10:00:00.000Z",
    usedBy: { jobs: [], characters: [] },
    groups: [],
    groupsLocked: false,
    ...overrides,
  };
}

describe("group filter", () => {
  const items = [
    makeItem({ id: "both", name: "both.png", groups: ["outfit", "pose"] }),
    makeItem({ id: "none", name: "none.png" }),
    makeItem({ id: "clip", name: "clip.mp4", kind: "video" }),
  ];
  const ids = (group: "all" | "pose" | "none") => filterAndSortGalleryItems(items, { query: "", group, sort: "lastUsed" }).map((item) => item.id);

  it("leaves videos out of every choice but all", () => {
    expect(ids("all")).toHaveLength(3);
    expect(ids("pose")).toEqual(["both"]);
    expect(ids("none")).toEqual(["none"]);
  });
});

describe("filterAndSortGalleryItems", () => {
  const items: GalleryItem[] = [
    makeItem({
      id: "a",
      name: "Portrait-Studio.png",
      kind: "image",
      createdAt: "2026-12-01T10:00:00.000Z",
      lastUsedAt: "2026-12-05T10:00:00.000Z",
    }),
    makeItem({
      id: "b",
      name: "Dance-Clip.mp4",
      kind: "video",
      durationSeconds: 8.4,
      createdAt: "2026-12-04T10:00:00.000Z",
      lastUsedAt: "2026-12-04T10:00:00.000Z",
    }),
    makeItem({
      id: "c",
      name: "Street-Outfit.webp",
      kind: "image",
      createdAt: "2026-12-03T10:00:00.000Z",
      lastUsedAt: "2026-12-06T10:00:00.000Z",
    }),
  ];

  it("sorts by lastUsed descending by default", () => {
    expect(filterAndSortGalleryItems(items, { query: "", sort: "lastUsed" }).map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("sorts by created descending when requested", () => {
    expect(filterAndSortGalleryItems(items, { query: "", sort: "created" }).map((i) => i.id)).toEqual(["b", "c", "a"]);
  });

  it("filters by kind and case-insensitive trimmed name query", () => {
    expect(filterAndSortGalleryItems(items, { query: "", kind: "video", sort: "lastUsed" }).map((i) => i.id)).toEqual(["b"]);
    expect(filterAndSortGalleryItems(items, { query: "  outfit ", kind: "image", sort: "lastUsed" }).map((i) => i.id)).toEqual(["c"]);
    expect(filterAndSortGalleryItems(items, { query: "dance", kind: "image", sort: "lastUsed" })).toEqual([]);
  });

  it("filters generated results by origin", () => {
    const generated = makeItem({ id: "g", name: "JOB 001 Sheet 01.png", origin: { kind: "generated", jobId: "j1", panelIndex: 1 } });
    expect(filterAndSortGalleryItems([...items, generated], { query: "", kind: "generated", sort: "lastUsed" }).map((i) => i.id)).toEqual(["g"]);
    expect(filterAndSortGalleryItems([...items, generated], { query: "", kind: "image", sort: "lastUsed" }).map((i) => i.id)).toContain("g");
  });
});

describe("nextGalleryIndex", () => {
  it("moves across rows and columns with clamping", () => {
    expect(nextGalleryIndex(0, "ArrowRight", 7, 4)).toBe(1);
    expect(nextGalleryIndex(6, "ArrowRight", 7, 4)).toBe(6);
    expect(nextGalleryIndex(0, "ArrowLeft", 7, 4)).toBe(0);
    expect(nextGalleryIndex(2, "ArrowDown", 7, 4)).toBe(6);
    expect(nextGalleryIndex(3, "ArrowDown", 7, 4)).toBe(6);
    expect(nextGalleryIndex(5, "ArrowUp", 7, 4)).toBe(1);
    expect(nextGalleryIndex(1, "ArrowUp", 7, 4)).toBe(0);
    expect(nextGalleryIndex(4, "Home", 7, 4)).toBe(0);
    expect(nextGalleryIndex(1, "End", 7, 4)).toBe(6);
  });

  it("handles empty lists, out-of-range current index, and unknown keys", () => {
    expect(nextGalleryIndex(0, "ArrowRight", 0, 4)).toBeNull();
    expect(nextGalleryIndex(-1, "ArrowDown", 5, 3)).toBe(0);
    expect(nextGalleryIndex(-1, "ArrowUp", 5, 3)).toBe(4);
    expect(nextGalleryIndex(0, "KeyA", 5, 3)).toBeNull();
  });
});

describe("media formatting helpers", () => {
  it("formats resolution and rounded duration", () => {
    expect(formatResolution(1920, 1080)).toBe("1920 × 1080");
    expect(formatResolution(undefined, 1080)).toBeUndefined();
    expect(formatMediaDuration(7.6)).toBe("8s");
    expect(formatMediaDuration(7.6, "id")).toBe("8 dtk");
    expect(formatMediaDuration(undefined)).toBeUndefined();
  });
});
