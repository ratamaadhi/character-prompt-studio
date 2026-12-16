// Tests for the pure updater install-location module.
import { describe, expect, it, vi } from "vitest";
import { checkMacBundleLocation, linuxUpdateKind } from "./install-location.ts";

describe("install location", () => {
  it("finds the app and checks the parent directory", () => {
    const isWritable = vi.fn(() => true);
    expect(checkMacBundleLocation("/Applications/X.app/Contents/MacOS/X", { isWritable })).toEqual({ ok: true, bundlePath: "/Applications/X.app" });
    expect(isWritable).toHaveBeenCalledWith("/Applications");
  });
  it("rejects invalid, mounted, translocated and unwritable locations (English by default, Indonesian when id)", () => {
    const yes = { isWritable: () => true };
    expect(checkMacBundleLocation("/tmp/X", yes).ok).toBe(false);
    expect(checkMacBundleLocation("/Volumes/Disk/X.app/Contents/MacOS/X", yes)).toMatchObject({ ok: false, reason: expect.stringContaining("Applications") });
    expect(checkMacBundleLocation("/private/var/AppTranslocation/id/X.app/Contents/MacOS/X", yes)).toMatchObject({ ok: false, reason: expect.stringContaining("Applications") });
    expect(checkMacBundleLocation("/Applications/X.app/Contents/MacOS/X", { isWritable: () => false })).toMatchObject({ ok: false, reason: expect.stringContaining("manually") });
    expect(checkMacBundleLocation("/Applications/X.app/Contents/MacOS/X", { isWritable: () => false, locale: "id" })).toMatchObject({ ok: false, reason: expect.stringContaining("manual") });
  });
  it("only selects AppImage when APPIMAGE is nonempty", () => {
    expect(linuxUpdateKind({ APPIMAGE: "/tmp/app.AppImage" })).toBe("appimage");
    expect(linuxUpdateKind({ APPIMAGE: "" })).toBe("manual");
    expect(linuxUpdateKind({})).toBe("manual");
  });
});
