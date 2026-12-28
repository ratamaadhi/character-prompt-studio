import { expect, it } from "vitest";
import { framePhrase, frameRatios, promptWithRatio, statedAspect } from "./ratio.ts";

it("names the orientation that matches every ratio", () => {
  for (const ratio of frameRatios) {
    const [width, height] = ratio.split(":").map(Number) as [number, number];
    const orientation = width === height ? "square" : width < height ? "vertical" : "horizontal";
    expect(framePhrase(ratio)).toBe(`${orientation} ${ratio}`);
  }
});

it("reads back the frame a prompt states, the chosen ratio first", () => {
  for (const ratio of frameRatios) {
    const [width, height] = ratio.split(":").map(Number) as [number, number];
    expect(statedAspect(promptWithRatio("A raw vertical 9:16 photo.", ratio))).toBe(width / height);
  }
  expect(statedAspect("A raw vertical 9:16 photo.")).toBe(9 / 16);
  expect(statedAspect("A photo taken at 12:30.")).toBeUndefined();
  expect(statedAspect("A square 1:0 frame.")).toBeUndefined();
});
