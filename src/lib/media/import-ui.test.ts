import { describe, expect, it } from "vitest";
import { nearestFrame, panView, pastedUrl, revealInView, rulerStep, timecode, timelineFrames, urlOrigin, zoomView } from "./import-ui";
describe("URL import helpers", () => {
  it("accepts only complete http(s) URLs from paste", () => {
    expect(pastedUrl(" https://example.com/post ")).toBe("https://example.com/post");
    expect(pastedUrl("https://youtu.be/iKuf3ps7VEM?si=t3lMNZ3I05K0yOmM")).toBe("https://youtu.be/iKuf3ps7VEM");
    expect(pastedUrl("https://www.youtube.com/watch?v=abc&t=42&si=x&feature=shared")).toBe("https://www.youtube.com/watch?v=abc&t=42");
    expect(pastedUrl("https://www.instagram.com/p/DUf0DYTE9QE/?igsh=MW1x&img_index=3")).toBe("https://www.instagram.com/p/DUf0DYTE9QE/?img_index=3");
    expect(pastedUrl("https://www.tiktok.com/@a/video/1?is_from_webapp=1&sender_device=pc&_r=1&_t=ZS")).toBe("https://www.tiktok.com/@a/video/1");
    expect(pastedUrl("https://x.com/a/status/1?s=20&t=abc")).toBe("https://x.com/a/status/1");
    expect(pastedUrl("https://example.com/a?utm_source=x&id=7")).toBe("https://example.com/a?id=7");
    expect(pastedUrl("look https://example.com")).toBeNull();
    expect(pastedUrl("file:///tmp/a")).toBeNull();
    expect(pastedUrl("https://user:pass@example.com")).toBeNull();
  });
  it("snaps and clamps the clip window and frame", () => {
    const frames = [0, 0.04, 0.11, 0.18, 10, 10.04];
    expect(timelineFrames(frames, 25, true)).toEqual([0, 0.04, 0.11, 0.18, 10]);
    expect(nearestFrame(frames, 20)).toBe(5);
    expect(nearestFrame(frames, -1)).toBe(0);
    expect(nearestFrame(frames, 0.1)).toBe(2);
    expect(nearestFrame(frames, 0.075)).toBe(1);
    expect(nearestFrame(frames, 5.09)).toBe(3);
  });
  it("formats timecodes to the millisecond", () => {
    expect(timecode(0)).toBe("00:00.000");
    expect(timecode(4.2104)).toBe("00:04.210");
    expect(timecode(75.5)).toBe("01:15.500");
    expect(timecode(3725.001)).toBe("1:02:05.001");
  });
  it("spaces ruler labels by the available width", () => {
    expect(rulerStep(12, 900)).toBe(1);
    expect(rulerStep(12, 300)).toBe(5);
    expect(rulerStep(600, 900)).toBe(60);
  });
  it("records the selected source position", () => {
    expect(urlOrigin("https://example.com", "clip", 7)).toEqual({ kind: "url", url: "https://example.com", startSeconds: 7 });
    expect(urlOrigin("https://example.com", "frame", 2)).toEqual({ kind: "url", url: "https://example.com", frameSeconds: 2 });
  });
  it("zooms around an anchor within limits", () => {
    const all = { start: 0, span: 600 };
    expect(zoomView(all, 600, 2, 300, 45)).toEqual({ start: 150, span: 300 });
    expect(zoomView(all, 600, 2, 0, 45)).toEqual({ start: 0, span: 300 });
    expect(zoomView({ start: 100, span: 60 }, 600, 4, 130, 45)).toEqual({ start: 107.5, span: 45 });
    expect(zoomView({ start: 500, span: 100 }, 600, 0.1, 550, 45)).toEqual({ start: 0, span: 600 });
    expect(zoomView(all, 30, 2, 10, 45)).toEqual({ start: 0, span: 30 });
  });
  it("pans and reveals without leaving the video", () => {
    expect(panView({ start: 100, span: 60 }, 600, -500)).toEqual({ start: 0, span: 60 });
    expect(panView({ start: 100, span: 60 }, 600, 1000)).toEqual({ start: 540, span: 60 });
    const view = { start: 100, span: 60 };
    expect(revealInView(view, 600, 110, 125)).toBe(view);
    expect(revealInView(view, 600, 200, 215)).toEqual({ start: 161, span: 60 });
    expect(revealInView(view, 600, 40, 55)).toEqual({ start: 34, span: 60 });
  });
});
