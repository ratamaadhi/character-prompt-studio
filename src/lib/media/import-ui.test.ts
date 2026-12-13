import { describe, expect, it } from "vitest";
import { pastedUrl, timelinePosition, urlOrigin } from "./import-ui";
describe("URL import helpers", () => {
  it("accepts only complete http(s) URLs from paste", () => {
    expect(pastedUrl(" https://example.com/post ")).toBe("https://example.com/post");
    expect(pastedUrl("look https://example.com")).toBeNull();
    expect(pastedUrl("file:///tmp/a")).toBeNull();
    expect(pastedUrl("https://user:pass@example.com")).toBeNull();
  });
  it("snaps and clamps the clip window and frame", () => {
    expect(timelinePosition(7.04, 25, 10, true)).toBe(7);
    expect(timelinePosition(20, 25, 10, true)).toBe(10);
    expect(timelinePosition(-1, 25, 10, false)).toBe(0);
    expect(timelinePosition(25, 25, 10, false)).toBe(24.9);
  });
  it("records the selected source position", () => {
    expect(urlOrigin("https://example.com", "clip", 7)).toEqual({ kind: "url", url: "https://example.com", startSeconds: 7 });
    expect(urlOrigin("https://example.com", "frame", 2)).toEqual({ kind: "url", url: "https://example.com", frameSeconds: 2 });
  });
});
