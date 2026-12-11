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
      { id: "subject", label: "Subjek", locations: ["center"], boxes: [[100, 100, 900, 950]], changed: false },
      { id: "pose:0", label: "Pose 1", locations: ["center"], boxes: [[100, 100, 900, 950]], changed: false },
      { id: "outfit:0", label: "Outfit 1", locations: ["worn", "flat-lay"], boxes: [[250, 220, 650, 520], [50, 600, 200, 800]], changed: true },
      { id: "scene", label: "Latar", locations: [], changed: false },
    ]);

    expect(regions.map((r) => r.key)).toEqual([
      "subject:0",
      "pose:0:0",
      "outfit:0:0",
      "outfit:0:1",
    ]);

    const zByKey = new Map(regions.map((r) => [r.key, r.zIndex]));
    // Smallest box (outfit:0:1, 150x200 = 30k) sits on top of outfit:0:0 (400x300 = 120k),
    // which sits on top of subject (680k), which breaks tie above pose:0 (680k).
    expect(zByKey.get("outfit:0:1")).toBeGreaterThan(zByKey.get("outfit:0:0")!);
    expect(zByKey.get("outfit:0:0")).toBeGreaterThan(zByKey.get("subject:0")!);
    expect(zByKey.get("subject:0")).toBeGreaterThan(zByKey.get("pose:0:0")!);
  });

  it("computes percent coordinates and location metadata", () => {
    const [region] = buildOverlayRegions([
      { id: "text:0", label: "Judul", locations: ["top center"], boxes: [[200, 50, 800, 150]], changed: true },
    ]);
    expect(region).toMatchObject({
      key: "text:0:0",
      partId: "text:0",
      label: "Judul",
      location: "top center",
      changed: true,
      leftPct: 20,
      topPct: 5,
      widthPct: 60,
      heightPct: 10,
    });
  });
});

describe("getPillPosition", () => {
  it("places pill above box when there is vertical headroom", () => {
    expect(getPillPosition([200, 150, 500, 400])).toEqual({ vertical: "above", horizontal: "start" });
  });

  it("places pill below box when near the top edge", () => {
    expect(getPillPosition([200, 20, 500, 140])).toEqual({ vertical: "below", horizontal: "start" });
  });

  it("places pill inside top when box spans nearly full height", () => {
    expect(getPillPosition([50, 20, 950, 960])).toEqual({ vertical: "inside-top", horizontal: "start" });
  });

  it("anchors pill to right edge when box starts near the right side", () => {
    expect(getPillPosition([720, 200, 960, 400])).toEqual({ vertical: "above", horizontal: "end" });
  });
});
