import { expect, it } from "vitest";
import { framePhrase, frameRatios } from "./ratio.ts";

it("names the orientation that matches every ratio", () => {
  for (const ratio of frameRatios) {
    const [width, height] = ratio.split(":").map(Number) as [number, number];
    const orientation = width === height ? "square" : width < height ? "vertical" : "horizontal";
    expect(framePhrase(ratio)).toBe(`${orientation} ${ratio}`);
  }
});
