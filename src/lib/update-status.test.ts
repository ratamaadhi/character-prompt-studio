import { describe, expect, it } from "vitest";
import { canCheck, describeUpdate, formatChecked, releaseNotesText } from "./update-status";

describe("describeUpdate", () => {
  it("labels every state in Indonesian", () => {
    expect(describeUpdate({ state: "idle", lastChecked: null })).toMatchObject({ label: "Versi terbaru", detail: "Belum pernah dicek." });
    expect(describeUpdate({ state: "checking" })).toMatchObject({ busy: true });
    expect(describeUpdate({ state: "downloading", version: "0.2.0", percent: 42 })).toMatchObject({ label: "Mengunduh 42%", busy: true });
    expect(describeUpdate({ state: "ready", version: "0.2.0", notes: "" }).detail).toContain("0.2.0");
    expect(describeUpdate({ state: "manual", version: "0.2.0", notes: "", downloadUrl: null, reason: "Paket .deb." })).toMatchObject({ label: "Unduh manual", detail: "Paket .deb." });
    expect(describeUpdate({ state: "error", message: "Gagal.", lastChecked: null, downloadUrl: null })).toMatchObject({ tone: "error", detail: "Gagal. Belum pernah dicek." });
    expect(describeUpdate({ state: "unsupported", reason: "Dev." })).toMatchObject({ tone: "muted", detail: "Dev." });
  });

  it("formats the last check time, tolerating junk", () => {
    expect(formatChecked("2026-12-11T08:00:00Z")).toMatch(/^Terakhir dicek .*2026/);
    expect(formatChecked("nope")).toBe("Belum pernah dicek.");
  });

  it("allows a check only when nothing is in progress or prepared", () => {
    expect(canCheck({ state: "idle", lastChecked: null })).toBe(true);
    expect(canCheck({ state: "error", message: "x", lastChecked: null, downloadUrl: null })).toBe(true);
    expect(canCheck({ state: "checking" })).toBe(false);
    expect(canCheck({ state: "ready", version: "1", notes: "" })).toBe(false);
    expect(canCheck({ state: "unsupported", reason: "x" })).toBe(false);
  });
});

describe("releaseNotesText", () => {
  it("keeps link text and drops every URL", () => {
    const md = [
      "## What's Changed",
      "* Faster import by @someone in [#56](https://github.com/o/r/pull/56)",
      "* See https://github.com/o/r/issues/1 for details",
      "![shot](https://example.com/a.png)",
      "",
      "",
      "",
      "**Full Changelog**: https://github.com/o/r/compare/v0.7.0...v0.8.0",
    ].join("\n");
    expect(releaseNotesText(md)).toBe("## What's Changed\n* Faster import by @someone in #56\n* See  for details");
  });

  it("returns empty text for notes that were only links", () => {
    expect(releaseNotesText("Full Changelog: <https://github.com/o/r/compare/a...b>")).toBe("");
  });
});
