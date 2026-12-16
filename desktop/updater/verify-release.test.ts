// Tests for the pure updater verify-release module.
import { describe, expect, it } from "vitest";
import { createKey } from "../../scripts/release-keygen.ts";
import { signDetached } from "../../scripts/release-sign.ts";
import { buildManifest, classify, serializeManifest } from "./manifest.ts";
import { UpdateRejected, verifyRelease, type UpdateTarget } from "./verify-release.ts";
import type { FeedRelease } from "./release-feed.ts";

const version = "0.2.0";
const names = ["mac-arm64.zip", "mac-x64.zip", "win-x64-setup.exe", "linux-x64.AppImage"].map((suffix) => `Character-Prompt-Studio-${version}-${suffix}`);
const manifest = buildManifest(version, names.map((name) => ({ name, ...classify(name, version)!, size: 100, sha256: "a".repeat(64) })));
const release: FeedRelease = { tag: `v${version}`, version, prerelease: false, htmlUrl: "https://example.com", assets: manifest.files.map((f) => ({ name: f.name, size: f.size, url: "https://example.com/asset" })) };
const target: UpdateTarget = { platform: "darwin", arch: "arm64", kind: "zip" };
const key = createKey();
function input(text = serializeManifest(manifest)) {
  const manifestBytes = Buffer.from(text);
  return { manifestBytes, signatureText: signDetached(manifestBytes, key.privateKey), release, current: "0.1.0", target, keys: [key.entry] };
}
describe("verify release", () => {
  it("returns the verified file, release asset and signing key", () => {
    const result = verifyRelease(input());
    expect(result.version).toBe(version);
    expect(result.keyId).toBe(key.entry.id);
    expect(result.file.name).toBe(names[0]);
    expect(result.asset.name).toBe(result.file.name);
  });
  it("rejects untrusted keys and manifests edited after signing", () => {
    const original = input();
    expect(() => verifyRelease({ ...original, keys: [createKey().entry] })).toThrow(/Invalid update signature/);
    expect(() => verifyRelease({ ...original, keys: [createKey().entry], locale: "id" })).toThrow(/Tanda tangan/);
    expect(() => verifyRelease({ ...original, manifestBytes: Buffer.from(serializeManifest(manifest) + " ") })).toThrow(UpdateRejected);
  });
  it("rejects invalid manifest even when signed", () => {
    expect(() => verifyRelease(input("{"))).toThrow(/Invalid update manifest/);
    expect(() => verifyRelease(input(JSON.stringify({ ...manifest, files: [...manifest.files, manifest.files[0]] })))).toThrow(/Invalid update manifest/);
  });
  it("rejects mismatched, equal, older and invalid versions", () => {
    expect(() => verifyRelease({ ...input(), release: { ...release, version: "0.3.0" } })).toThrow(/does not match/);
    for (const current of ["0.2.0", "0.3.0"]) expect(() => verifyRelease({ ...input(), current })).toThrow(/newer/);
    expect(() => verifyRelease({ ...input(), current: "invalid" })).toThrow(/invalid/);
  });
  it("rejects missing target and missing or resized release asset", () => {
    expect(() => verifyRelease({ ...input(), target: { platform: "linux", arch: "arm64", kind: "appimage" } })).toThrow(/for this device/);
    expect(() => verifyRelease({ ...input(), release: { ...release, assets: [] } })).toThrow(/missing from the release/);
    expect(() => verifyRelease({ ...input(), release: { ...release, assets: release.assets.map((a) => ({ ...a, size: a.size + 1 })) } })).toThrow(/size does not match/);
  });
});
