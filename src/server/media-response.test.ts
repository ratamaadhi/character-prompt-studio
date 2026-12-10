import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { mediaResponse } from "./media-response.server.ts";

const dir = mkdtempSync(join(tmpdir(), "studio-media-response-"));
const path = join(dir, "clip.mp4");
writeFileSync(path, "0123456789");
const file = { path, mime: "video/mp4", size: 10 };

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("mediaResponse", () => {
  it("streams the whole file with long-lived cache headers", async () => {
    const res = mediaResponse(file, null);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("video/mp4");
    expect(res.headers.get("content-length")).toBe("10");
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("0123456789");
  });

  it.each([
    ["bytes=2-5", "2345", "bytes 2-5/10"],
    ["bytes=7-", "789", "bytes 7-9/10"],
    ["bytes=-3", "789", "bytes 7-9/10"],
    ["bytes=8-100", "89", "bytes 8-9/10"],
  ])("answers %s with only the requested slice", async (header, text, contentRange) => {
    const res = mediaResponse(file, header);
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe(contentRange);
    expect(res.headers.get("content-length")).toBe(String(text.length));
    expect(await res.text()).toBe(text);
  });

  it("rejects a range past the end", () => {
    const res = mediaResponse(file, "bytes=10-");
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe("bytes */10");
  });

  it("ignores ranges it does not handle", async () => {
    const res = mediaResponse(file, "bytes=0-1,4-5");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("0123456789");
  });
});
