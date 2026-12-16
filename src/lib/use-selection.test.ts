// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { rangeSelection, toggleId, useSelection, visibleSelection } from "./use-selection";

type Item = { id: string; pickable: boolean };

const items: Item[] = [{ id: "a", pickable: true }, { id: "b", pickable: false }, { id: "c", pickable: true }];
const canPick = (item: Item) => item.pickable;

describe("selection logic", () => {
  it("toggles ids", () => {
    expect(toggleId([], "a")).toEqual(["a"]);
    expect(toggleId(["a"], "a")).toEqual([]);
  });
  it("selects a range excluding unpickable items", () => {
    expect(rangeSelection(["a"], items, "a", "c", canPick)).toEqual(["a", "c"]);
  });
  it("only returns visible, pickable items", () => {
    expect(visibleSelection(["a", "b", "c"], items.slice(1), canPick)).toEqual([items[2]]);
  });
});

describe("useSelection", () => {
  // Vitest runs without globals here, so Testing Library can't register its own cleanup.
  afterEach(cleanup);

  function setup(initial: { visible?: Item[]; resetKey?: string } = {}) {
    return renderHook(
      ({ visible, resetKey }) => useSelection(visible, { resetKey, canPick }),
      { initialProps: { visible: items, resetKey: "all|0", ...initial } },
    );
  }

  it("clears the picks when resetKey changes", () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle("a"));
    act(() => result.current.toggle("c"));
    expect(result.current.selected.map((item) => item.id)).toEqual(["a", "c"]);

    rerender({ visible: items, resetKey: "video|0" });
    expect(result.current.selected).toEqual([]);
    expect(result.current.active).toBe(false);
  });

  it("keeps the picks when only the list changes", () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle("a"));

    // Same key, reordered list: what sorting does.
    rerender({ visible: [...items].reverse(), resetKey: "all|0" });
    expect(result.current.has("a")).toBe(true);
  });

  it("does not bring back picks that left the list once they return", () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle("a"));

    rerender({ visible: items.slice(1), resetKey: "all|0" });
    expect(result.current.selected).toEqual([]);
    rerender({ visible: items, resetKey: "all|0" });
    expect(result.current.has("a")).toBe(false);
  });

  it("ignores items it can't pick", () => {
    const { result } = setup();
    act(() => result.current.toggle("b"));
    expect(result.current.active).toBe(false);
  });

  it("clears on Escape unless something else handled it", () => {
    const { result } = setup();
    act(() => result.current.toggle("a"));

    const handled = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    handled.preventDefault();
    act(() => { window.dispatchEvent(handled); });
    expect(result.current.has("a")).toBe(true);

    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(result.current.selected).toEqual([]);
  });
});
