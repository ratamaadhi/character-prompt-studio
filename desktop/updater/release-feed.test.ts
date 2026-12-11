// Tests for the pure updater release-feed module.
import { describe, expect, it } from "vitest";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./manifest.ts";
import { parseReleases, pickUpdate } from "./release-feed.ts";

const asset = (name: string) => ({ name, browser_download_url: `https://example.com/${name}`, size: 12 });
const entry = (tag: string, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, html_url: "https://example.com", assets: [asset(MANIFEST_FILE), asset(SIGNATURE_FILE)], ...extra });
describe("release feed", () => {
  it("ignores malformed releases and assets, drafts and invalid tags", () => {
    expect(parseReleases(null)).toEqual([]);
    const result = parseReleases([null, 5, entry("1.0.0"), entry("vv1.0.0"), entry("v1.0.0", { draft: true }), entry("v1.2.0-beta.1", { assets: [asset("ok"), {}, null, { ...asset("bad"), size: -1 }] })]);
    expect(result).toEqual([{ tag: "v1.2.0-beta.1", version: "1.2.0-beta.1", prerelease: true, htmlUrl: "https://example.com", assets: [{ name: "ok", url: "https://example.com/ok", size: 12 }] }]);
    expect(parseReleases([entry("v1.0.0", { prerelease: true })])[0]?.prerelease).toBe(true);
  });
  it("selects the highest eligible release, respecting signatures, skips and prereleases", () => {
    const releases = parseReleases([entry("v1.1.0"), entry("v1.4.0", { assets: [asset(MANIFEST_FILE)] }), entry("v1.3.0-beta.1"), entry("v1.2.0"), entry("v1.0.0")]);
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: false })?.version).toBe("1.2.0");
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: true })?.version).toBe("1.3.0-beta.1");
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: true, skipVersions: ["1.3.0-beta.1", "1.2.0"] })?.version).toBe("1.1.0");
    expect(pickUpdate(releases, { current: "2.0.0", allowPrerelease: true })).toBeNull();
  });
});
