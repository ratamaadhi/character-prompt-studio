import { describe, expect, it } from "vitest";
import {
  buildOverlayRegions,
  getContainedImageRect,
  getPillPosition,
  normalizeBox,
} from "./overlay-geometry.ts";

describe("getContainedImageRect", () => {
  it("returns full container when aspect ratios match", () => {
    expect(getContainedImageRect(400, 600, 1000, 1500)).toEqual({
      leftPct: 0,
      topPct: 0,
      widthPct: 100,
      heightPct: 100,
    });
  });

  it("pillarboxes left and right when image is taller than container", () => {
    // 2:3 image inside a 400x400 square container -> rendered width is 266.667, left is 66.667
    const rect = getContainedImageRect(400, 400, 1000, 1500);
    expect(rect.topPct).toBe(0);
    expect(rect.heightPct).toBe(100);
    expect(rect.widthPct).toBeCloseTo((2 / 3) * 100, 5);
    expect(rect.leftPct).toBeCloseTo(((1 - 2 / 3) / 2) * 100, 5);
  });

  it("letterboxes top and bottom when image is wider than container", () => {
    // 16:9 image inside a 400x400 square container -> rendered height is 225, top is 87.5
    const rect = getContainedImageRect(400, 400, 1600, 900);
    expect(rect.leftPct).toBe(0);
    expect(rect.widthPct).toBe(100);
    expect(rect.heightPct).toBeCloseTo((9 / 16) * 100, 5);
    expect(rect.topPct).toBeCloseTo(((1 - 9 / 16) / 2) * 100, 5);
  });

  it("falls back to full container when dimensions are missing or zero", () => {
    expect(getContainedImageRect(0, 400, 1000, 1000)).toEqual({
      leftPct: 0,
      topPct: 0,
      widthPct: 100,
      heightPct: 100,
    });
    expect(getContainedImageRect(400, 400, 0, 1000)).toEqual({
      leftPct: 0,
      topPct: 0,
      widthPct: 100,
      heightPct: 100,
    });
  });
});

describe("normalizeBox", () => {
  it("clamps coordinates into 0–1000", () => {
    expect(normalizeBox([-20, 10, 1200, 990])).toEqual([0, 10, 1000, 990]);
  });

  it("rejects inverted or zero-area boxes", () => {
    expect(normalizeBox([500, 100, 500, 400])).toBeNull();
    expect(normalizeBox([600, 100, 400, 400])).toBeNull();
    expect(normalizeBox([100, 500, 400, 400])).toBeNull();
  });
});

describe("buildOverlayRegions", () => {
  it("keeps logical part order while giving smallest area highest zIndex", () => {
    const regions = buildOverlayRegions([
      { id: "subject", label: "Subjek", regions: [{location: "center", box: [100, 100, 900, 950]}], changed: false },
      { id: "outfit:0", label: "Outfit 1", regions: [{location: "worn", box: [250, 220, 650, 520]}, {location: "flat-lay", box: [50, 600, 200, 800]}], changed: true },
      { id: "scene", label: "Latar", changed: false },
    ]);

    expect(regions.map((r) => r.key)).toEqual([
      "subject:0",
      "outfit:0:0",
      "outfit:0:1",
    ]);

    const zByKey = new Map(regions.map((r) => [r.key, r.zIndex]));
    // Smallest box (outfit:0:1, 150x200 = 30k) sits on top of outfit:0:0 (400x300 = 120k),
    // which sits on top of the subject (680k). Pose parts carry no regions (core), so they never compete.
    expect(zByKey.get("outfit:0:1")).toBeGreaterThan(zByKey.get("outfit:0:0")!);
    expect(zByKey.get("outfit:0:0")).toBeGreaterThan(zByKey.get("subject:0")!);
    for (const region of regions) {
      const x = region.leftPct + region.widthPct / 2;
      const y = region.topPct + region.heightPct / 2;
      expect(regions.some(other => other.partId !== region.partId && other.zIndex > region.zIndex && x > other.leftPct && x < other.leftPct + other.widthPct && y > other.topPct && y < other.topPct + other.heightPct)).toBe(false);
    }
  });

  it("computes percent coordinates, description, and location metadata", () => {
    const [region] = buildOverlayRegions([
      { id: "text:0", label: "Judul", description: "SOLO DEV LIFE", regions: [{location: "top center", box: [200, 50, 800, 150]}], changed: true },
    ]);
    expect(region).toMatchObject({
      key: "text:0:0",
      partId: "text:0",
      label: "Judul",
      description: "SOLO DEV LIFE",
      location: "top center",
      changed: true,
      nearFullFrame: false,
      leftPct: 20,
      topPct: 5,
      widthPct: 60,
      heightPct: 10,
    });
  });

  it("marks near-full-frame boxes and places them below all other regions", () => {
    const regions = buildOverlayRegions([
      { id: "element:0", label: "Panel 1", regions: [{ location: "center", box: [100, 100, 900, 950] }], changed: false },
      { id: "element:1", label: "Elemen latar 1", regions: [{ location: "full frame", box: [20, 20, 960, 960] }], changed: false },
    ]);
    const byKey = new Map(regions.map((r) => [r.key, r]));
    expect(byKey.get("element:1:0")?.nearFullFrame).toBe(true);
    expect(byKey.get("element:0:0")?.nearFullFrame).toBe(false);
    expect(byKey.get("element:1:0")!.zIndex).toBeLessThan(byKey.get("element:0:0")!.zIndex);
  });
});

describe("getPillPosition", () => {
  it("uses measured pixels to place and clamp labels", () => {
    expect(getPillPosition([200, 500, 500, 700], 200, 200, 80, 20)).toEqual({left: 40, top: 74});
    expect(getPillPosition([900, 0, 1000, 100], 100, 100, 80, 20)).toEqual({left: 20, top: 16});
    expect(getPillPosition([0, 0, 1000, 1000], 100, 100, 80, 20)).toEqual({left: 0, top: 6});
  });
});
