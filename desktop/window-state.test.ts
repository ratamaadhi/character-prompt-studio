import { describe, expect, it } from "vitest";
import { DEFAULT_SIZE, parseWindowState, resolveWindowBounds } from "./window-state.ts";

const primary = { x: 0, y: 0, width: 1920, height: 1080 };
const second = { x: 1920, y: 0, width: 1280, height: 1024 };

describe("parseWindowState", () => {
  it("reads a valid state and rounds numbers", () => {
    expect(parseWindowState('{"x":10.4,"y":20,"width":1200.2,"height":800,"maximized":true}')).toEqual({
      x: 10, y: 20, width: 1200, height: 800, maximized: true,
    });
  });
  it("rejects junk", () => {
    expect(parseWindowState("nope")).toBeUndefined();
    expect(parseWindowState('{"width":"a"}')).toBeUndefined();
    expect(parseWindowState("null")).toBeUndefined();
  });
  it("drops a half-given position", () => {
    expect(parseWindowState('{"x":5,"width":1000,"height":700}')).toEqual({ width: 1000, height: 700, maximized: false });
  });
});

describe("resolveWindowBounds", () => {
  it("uses defaults and no position when nothing is saved", () => {
    expect(resolveWindowBounds(undefined, [primary])).toEqual({ ...DEFAULT_SIZE, maximized: false });
  });
  it("keeps a position that is on a display", () => {
    const saved = { x: 100, y: 80, width: 1200, height: 800, maximized: false };
    expect(resolveWindowBounds(saved, [primary])).toEqual(saved);
  });
  it("keeps a position on a secondary display that still exists", () => {
    const saved = { x: 2000, y: 50, width: 1100, height: 700, maximized: false };
    expect(resolveWindowBounds(saved, [primary, second])).toMatchObject({ x: 2000, y: 50 });
  });
  it("drops the position when its monitor is gone", () => {
    const saved = { x: 2000, y: 50, width: 1100, height: 700, maximized: true };
    const out = resolveWindowBounds(saved, [primary]);
    expect(out.x).toBeUndefined();
    expect(out.y).toBeUndefined();
    expect(out).toMatchObject({ width: 1100, height: 700, maximized: true });
  });
  it("drops a window that is barely on screen", () => {
    const saved = { x: 1900, y: 1070, width: 1200, height: 800, maximized: false };
    expect(resolveWindowBounds(saved, [primary]).x).toBeUndefined();
  });
  it("shrinks a window larger than the primary display", () => {
    const small = { x: 0, y: 0, width: 1280, height: 720 };
    expect(resolveWindowBounds({ width: 3000, height: 2000, maximized: false }, [small])).toMatchObject({ width: 1280, height: 720 });
    // Never below the minimum size unless the display itself is smaller.
    expect(resolveWindowBounds({ width: 500, height: 300, maximized: false }, [primary])).toMatchObject({ width: 960, height: 640 });
  });
});
