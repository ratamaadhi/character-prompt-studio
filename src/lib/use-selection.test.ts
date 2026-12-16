import { describe, expect, it } from "vitest";
import { rangeSelection, toggleId, visibleSelection } from "./use-selection";

const items = [{ id: "a", pickable: true }, { id: "b", pickable: false }, { id: "c", pickable: true }];
const canPick = (item: typeof items[number]) => item.pickable;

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
