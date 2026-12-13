import { describe, expect, it } from "vitest";
import { nearestFrame, pastedUrl, rulerStep, timecode, timelineFrames, urlOrigin } from "./import-ui";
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
});
