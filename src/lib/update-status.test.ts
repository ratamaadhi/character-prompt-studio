import { describe, expect, it } from "vitest";
import { canCheck, describeUpdate, formatChecked } from "./update-status";

describe("describeUpdate", () => {
  it("labels every state in Indonesian", () => {
    expect(describeUpdate({ state: "idle", lastChecked: null })).toMatchObject({ label: "Versi terbaru", detail: "Belum pernah dicek." });
    expect(describeUpdate({ state: "checking" })).toMatchObject({ busy: true });
    expect(describeUpdate({ state: "downloading", version: "0.2.0", percent: 42 })).toMatchObject({ label: "Mengunduh 42%", busy: true });
    expect(describeUpdate({ state: "ready", version: "0.2.0", notesUrl: "u" }).detail).toContain("0.2.0");
    expect(describeUpdate({ state: "manual", version: "0.2.0", url: "u", reason: "Paket .deb." })).toMatchObject({ label: "Unduh manual", detail: "Paket .deb." });
    expect(describeUpdate({ state: "error", message: "Gagal.", lastChecked: null })).toMatchObject({ tone: "error", detail: "Gagal. Belum pernah dicek." });
    expect(describeUpdate({ state: "unsupported", reason: "Dev." })).toMatchObject({ tone: "muted", detail: "Dev." });
  });

  it("formats the last check time, tolerating junk", () => {
    expect(formatChecked("2026-12-11T08:00:00Z")).toMatch(/^Terakhir dicek .*2026/);
    expect(formatChecked("nope")).toBe("Belum pernah dicek.");
  });

  it("allows a check only when nothing is in progress or prepared", () => {
    expect(canCheck({ state: "idle", lastChecked: null })).toBe(true);
    expect(canCheck({ state: "error", message: "x", lastChecked: null })).toBe(true);
    expect(canCheck({ state: "checking" })).toBe(false);
    expect(canCheck({ state: "ready", version: "1", notesUrl: "u" })).toBe(false);
    expect(canCheck({ state: "unsupported", reason: "x" })).toBe(false);
  });
});
