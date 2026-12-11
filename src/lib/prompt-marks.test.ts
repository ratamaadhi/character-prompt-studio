import { describe, expect, it } from "vitest";
import { resolveChangeSpans } from "./prompt-marks";

describe("resolveChangeSpans", () => {
  it("keeps zero-width removed entries alongside adjacent and stacked spans", () => {
    const spans = resolveChangeSpans(
      [
        { start: 10, end: 25, part: "outfit:0" },
        { start: 25, end: 25, part: "outfit:1", removed: true },
        { start: 25, end: 25, part: "element:0", removed: true },
        { start: 25, end: 40, part: "scene" },
      ],
      60,
    );

    expect(spans).toEqual([
      { start: 10, end: 25, part: "outfit:0" },
      { start: 25, end: 25, part: "outfit:1", removed: true },
      { start: 25, end: 25, part: "element:0", removed: true },
      { start: 25, end: 40, part: "scene" },
    ]);
  });

  it("drops zero-width entries that are not marked removed and out-of-bounds spans", () => {
    const spans = resolveChangeSpans(
      [
        { start: 5, end: 5, part: "subject" },
        { start: 0, end: 15, part: "pose:0" },
        { start: 10, end: 20, part: "outfit:0" },
        { start: 18, end: 99, part: "scene" },
      ],
      30,
    );

    expect(spans).toEqual([{ start: 0, end: 15, part: "pose:0" }]);
  });
});
