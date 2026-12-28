// Tests for the pure updater release-feed module.
import { describe, expect, it } from "vitest";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./manifest.ts";
import { parseAtomTags, parseReleases, pickUpdate, withinUpdates } from "./release-feed.ts";

const asset = (name: string) => ({ name, browser_download_url: `https://example.com/${name}`, size: 12 });
const entry = (tag: string, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: [asset(MANIFEST_FILE), asset(SIGNATURE_FILE)], ...extra });
describe("release feed", () => {
  it("ignores malformed releases and assets, drafts and invalid tags", () => {
    expect(parseReleases(null)).toEqual([]);
    const result = parseReleases([null, 5, entry("1.0.0"), entry("vv1.0.0"), entry("v1.0.0", { draft: true }), entry("v1.2.0-beta.1", { assets: [asset("ok"), {}, null, { ...asset("bad"), size: -1 }] })]);
    expect(result).toEqual([{ tag: "v1.2.0-beta.1", version: "1.2.0-beta.1", prerelease: true, notes: "", assets: [{ name: "ok", url: "https://example.com/ok", size: 12 }] }]);
    expect(parseReleases([entry("v1.0.0", { prerelease: true })])[0]?.prerelease).toBe(true);
  });
  it("carries the release body as capped notes", () => {
    expect(parseReleases([entry("v1.0.0", { body: "## Changes" })])[0]?.notes).toBe("## Changes");
    expect(parseReleases([entry("v1.0.0", { body: "x".repeat(30_000) })])[0]?.notes).toHaveLength(20_000);
  });
  it("reads release tags from the Atom feed, not other ids", () => {
    const id = (value: string) => `<id>tag:github.com,2008:${value}</id>`;
    expect(parseAtomTags(`${id("https://github.com/o/r/releases")}<entry>${id("Repository/12/v1.1.0")}</entry><entry>${id("Repository/12/nightly")}</entry><entry>${id("Repository/12/v1.0.0")}</entry>`)).toEqual(["v1.1.0", "v1.0.0"]);
    expect(parseAtomTags("<html>")).toEqual([]);
  });
  it("selects the highest eligible release, respecting signatures, skips and prereleases", () => {
    const releases = parseReleases([entry("v1.1.0"), entry("v1.4.0", { assets: [asset(MANIFEST_FILE)] }), entry("v1.3.0-beta.1"), entry("v1.2.0"), entry("v1.0.0")]);
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: false })?.version).toBe("1.2.0");
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: true })?.version).toBe("1.3.0-beta.1");
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: true, skipVersions: ["1.3.0-beta.1", "1.2.0"] })?.version).toBe("1.1.0");
    expect(pickUpdate(releases, { current: "2.0.0", allowPrerelease: true })).toBeNull();
  });
  it("stops before updatesBelow, prereleases of that version included (D29)", () => {
    expect(withinUpdates("1.99.99", "2.0.0")).toBe(true);
    expect(withinUpdates("2.0.0", "2.0.0")).toBe(false);
    expect(withinUpdates("2.0.0-beta.1", "2.0.0")).toBe(false);
    expect(withinUpdates("2.0.1", "2.0.0")).toBe(false);
    const releases = parseReleases([entry("v1.9.0"), entry("v2.0.0-beta.1"), entry("v2.0.0"), entry("v2.1.0")]);
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: true, updatesBelow: "2.0.0" })?.version).toBe("1.9.0");
    expect(pickUpdate(releases, { current: "1.9.0", allowPrerelease: true, updatesBelow: "2.0.0" })).toBeNull();
    expect(pickUpdate(releases, { current: "1.0.0", allowPrerelease: false, updatesBelow: "3.0.0" })?.version).toBe("2.1.0");
  });
});
