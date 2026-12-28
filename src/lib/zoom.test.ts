import { describe, expect, it } from "vitest";
import { FIT, MAX_ZOOM, pan, swipeStep, zoomAt } from "./zoom.ts";

// A portrait image in a wide stage: it fits at 300 × 600.
const frame = { width: 900, height: 600, imageWidth: 1000, imageHeight: 2000 };

describe("zoomAt", () => {
  it("keeps the spot under the pointer in place", () => {
    const point = { x: 100, y: 200 };
    const view = zoomAt({ scale: 4, x: 0, y: 0 }, 1.5, point, frame);
    expect(view.scale).toBe(6);
    expect((point.x - view.x) / view.scale).toBeCloseTo(point.x / 4);
    expect((point.y - view.y) / view.scale).toBeCloseTo(point.y / 4);
  });

  it("stays between the whole image and the maximum", () => {
    expect(zoomAt(FIT, 100, { x: 0, y: 0 }, frame).scale).toBe(MAX_ZOOM);
    expect(zoomAt({ scale: 3, x: 0, y: 500 }, 0.01, { x: 50, y: 50 }, frame)).toEqual(FIT);
  });
});

it("pans only as far as the image's edge", () => {
  // At 2× the image is 600 × 1200: narrower than the stage, 300 px spare above and below.
  expect(pan({ scale: 2, x: 0, y: 0 }, 500, 500, frame)).toEqual({ scale: 2, x: 0, y: 300 });
  expect(pan(FIT, 40, -40, frame)).toEqual(FIT);
});

it("reads a sideways swipe, not a tap or a vertical drag", () => {
  expect(swipeStep(-80, 10)).toBe(1);
  expect(swipeStep(80, -10)).toBe(-1);
  expect(swipeStep(-20, 0)).toBe(0);
  expect(swipeStep(-80, 90)).toBe(0);
});
