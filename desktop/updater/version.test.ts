// Tests for the pure updater version module.
import { describe, expect, it } from "vitest";
import { compareVersions, isNewer, parseVersion } from "./version.ts";

describe("semver", () => {
  it("parses optional v, prerelease and build metadata", () => {
    expect(parseVersion("v1.2.3-beta.2+build.7")).toEqual({ major: 1, minor: 2, patch: 3, prerelease: ["beta", 2] });
    for (const invalid of ["", "1.2", "vv1.2.3", "01.2.3", "1.2.3-01", "1.2.3-", "1.2.3+", "1.2.3-a..b", "1.2.3+bad_"]) expect(parseVersion(invalid)).toBeNull();
  });
  it("implements prerelease precedence and ignores build metadata", () => {
    const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
    for (let i = 1; i < ordered.length; i++) { expect(compareVersions(ordered[i - 1]!, ordered[i]!)).toBe(-1); expect(isNewer(ordered[i]!, ordered[i - 1]!)).toBe(true); }
    expect(compareVersions("1.0.0+abc", "v1.0.0+xyz")).toBe(0);
    expect(compareVersions("1.0.0-1", "1.0.0-a")).toBe(-1);
    expect(compareVersions("9007199254740993.0.0", "9007199254740992.0.0")).toBe(1);
    expect(compareVersions("1.0.0-9007199254740993", "1.0.0-9007199254740992")).toBe(1);
    expect(() => compareVersions("bad", "1.0.0")).toThrow();
  });
});
