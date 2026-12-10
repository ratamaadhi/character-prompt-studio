import { describe, expect, it } from "vitest";
import { isSameApp, mediaFileName, mediaIdFromUrl } from "./open-media.ts";

describe("isSameApp", () => {
  it("matches only the app's own scheme and host", () => {
    expect(isSameApp("app://local/history", "app://local/")).toBe(true);
    expect(isSameApp("file:///etc/passwd", "app://local/")).toBe(false);
    expect(isSameApp("app://other/x", "app://local/")).toBe(false);
    expect(isSameApp("http://localhost:3000/a", "http://localhost:3000/")).toBe(true);
    expect(isSameApp("http://localhost:4000/a", "http://localhost:3000/")).toBe(false);
  });
});

describe("mediaIdFromUrl", () => {
  it("accepts the app's own media URLs", () => {
    expect(mediaIdFromUrl("app://local/api/media/abc-123.jpg", "app://local")).toBe("abc-123.jpg");
    expect(mediaIdFromUrl("http://localhost:3000/api/media/x1", "http://localhost:3000")).toBe("x1");
  });

  it("rejects other origins, other paths and traversal", () => {
    expect(mediaIdFromUrl("https://evil.test/api/media/x", "app://local")).toBeUndefined();
    expect(mediaIdFromUrl("app://local/about", "app://local")).toBeUndefined();
    expect(mediaIdFromUrl("app://local/api/media/a/b", "app://local")).toBeUndefined();
    expect(mediaIdFromUrl("not a url", "app://local")).toBeUndefined();
    expect(mediaIdFromUrl("other://x/api/media/a", "app://local")).toBeUndefined();
  });
});

describe("mediaFileName", () => {
  it("names the file after its content type so the OS picks the right viewer", () => {
    expect(mediaFileName("abc", "image/jpeg")).toBe("abc.jpg");
    expect(mediaFileName("abc.bin", "video/quicktime")).toBe("abc.mov");
    expect(mediaFileName("abc", "image/png; charset=binary")).toBe("abc.png");
  });

  it("keeps the id when the type is unknown", () => {
    expect(mediaFileName("abc.tiff", "application/octet-stream")).toBe("abc.tiff");
  });
});
