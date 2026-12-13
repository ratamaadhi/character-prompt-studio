import { describe, expect, it } from "vitest";
import { pastedUrl, timelineFrames, timelinePosition, urlOrigin } from "./import-ui";
describe("URL import helpers", () => {
  it("accepts only complete http(s) URLs from paste", () => {
    expect(pastedUrl(" https://example.com/post ")).toBe("https://example.com/post");
    expect(pastedUrl("look https://example.com")).toBeNull();
    expect(pastedUrl("file:///tmp/a")).toBeNull();
    expect(pastedUrl("https://user:pass@example.com")).toBeNull();
  });
  it("snaps and clamps the clip window and frame", () => {
    const frames = [0, 0.04, 0.11, 0.18, 10, 10.04];
    expect(timelineFrames(frames, 25, true)).toEqual([0, 0.04, 0.11, 0.18, 10]);
    expect(timelinePosition(20, frames)).toBe(5);
    expect(timelinePosition(-1, frames)).toBe(0);
    expect(timelinePosition(1.6, frames)).toBe(2);
  });
  it("records the selected source position", () => {
    expect(urlOrigin("https://example.com", "clip", 7)).toEqual({ kind: "url", url: "https://example.com", startSeconds: 7 });
    expect(urlOrigin("https://example.com", "frame", 2)).toEqual({ kind: "url", url: "https://example.com", frameSeconds: 2 });
  });
});
