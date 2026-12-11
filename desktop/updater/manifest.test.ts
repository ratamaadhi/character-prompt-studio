import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createKey } from "../../scripts/release-keygen.ts";
import { assetSnapshot, signDetached } from "../../scripts/release-sign.ts";
import { manifestForDir } from "../../scripts/update-manifest.ts";
import { verifyDetached } from "./keys.ts";
import {
  buildManifest,
  classify,
  compareWithRelease,
  manifestProblems,
  parseManifest,
  serializeManifest,
  type ManifestFile,
  type UpdateManifest,
} from "./manifest.ts";

const V = "0.2.0";
const INSTALLERS = [
  `Character-Prompt-Studio-${V}-mac-arm64.zip`,
  `Character-Prompt-Studio-${V}-mac-x64.zip`,
  `Character-Prompt-Studio-${V}-mac-arm64.dmg`,
  `Character-Prompt-Studio-${V}-mac-x64.dmg`,
  `Character-Prompt-Studio-${V}-win-x64-setup.exe`,
  `Character-Prompt-Studio-${V}-linux-x64.AppImage`,
  `Character-Prompt-Studio-${V}-linux-x64.deb`,
];

function fileFor(name: string, body = name): ManifestFile {
  const bytes = Buffer.from(body);
  return {
    name,
    ...classify(name, V)!,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

const manifest = (): UpdateManifest => buildManifest(V, INSTALLERS.map((n) => fileFor(n)));

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

describe("update manifest", () => {
  it("classifies installer names from the artifactName scheme and nothing else", () => {
    expect(classify(`Character-Prompt-Studio-${V}-mac-arm64.zip`, V)).toEqual({ platform: "darwin", arch: "arm64", kind: "zip" });
    expect(classify(`Character-Prompt-Studio-${V}-win-x64-setup.exe`, V)).toEqual({ platform: "win32", arch: "x64", kind: "nsis" });
    expect(classify(`Character-Prompt-Studio-${V}-linux-x64.AppImage`, V)?.kind).toBe("appimage");
    expect(classify("latest.yml", V)).toBeNull();
    expect(classify(`Character-Prompt-Studio-${V}-win-x64-setup.exe.blockmap`, V)).toBeNull();
    expect(classify(`Character-Prompt-Studio-0.1.9-mac-arm64.zip`, V)).toBeNull();
  });

  it("round-trips through serialize/parse with files sorted by name", () => {
    const m = manifest();
    expect(m.files.map((f) => f.name)).toEqual([...INSTALLERS].sort((a, b) => a.localeCompare(b)));
    expect(parseManifest(serializeManifest(m))).toEqual(m);
  });

  it("requires the four files updates install from", () => {
    const withoutWin = INSTALLERS.filter((n) => !n.endsWith(".exe")).map((n) => fileFor(n));
    expect(() => buildManifest(V, withoutWin)).toThrow(/nsis untuk win32-x64/);
  });

  it("rejects bad versions, hashes, sizes, duplicates, mislabelled files and foreign app ids", () => {
    const m = manifest();
    const bad = {
      ...m,
      app: "other.app",
      files: [
        { ...m.files[0]!, sha256: "xyz" },
        { ...m.files[1]!, name: "../evil.exe" },
        { ...m.files[2]!, size: 0 },
        { ...m.files[3]!, kind: "deb" },
        m.files[4]!,
        m.files[4]!,
        ...m.files.slice(5),
      ],
    } as unknown as UpdateManifest;
    const problems = manifestProblems(bad).join("\n");
    for (const p of ["other.app", "sha256 tidak valid", "../evil.exe: nama tidak sesuai", "ukuran tidak valid", "tidak cocok dengan namanya", "dua kali"]) {
      expect(problems).toContain(p);
    }
    expect(() => parseManifest("{")).toThrow(/JSON/);
    expect(() => parseManifest(JSON.stringify({ ...m, version: "v0.2" }))).toThrow(/versi tidak valid/);
  });

  it("compares against release assets by size and GitHub digest", () => {
    const m = manifest();
    const assets = m.files.map((f) => ({ name: f.name, size: f.size, digest: `sha256:${f.sha256}` }));
    const exe = m.files.find((f) => f.kind === "nsis")!.name;
    const extras = [
      { name: "latest.yml", size: 10, digest: null },
      { name: "latest-linux.yml", size: 10, digest: null },
      { name: `${exe}.blockmap`, size: 10, digest: null },
      { name: "update-manifest.json", size: 5, digest: null },
      { name: "update-manifest.json.sig", size: 5, digest: null },
    ];
    expect(compareWithRelease(m, [...assets, ...extras])).toEqual({ problems: [], needHashing: [] });

    const tampered = assets.map((a, i) => (i === 0 ? { ...a, digest: `sha256:${"0".repeat(64)}` } : i === 1 ? { ...a, size: a.size + 1 } : a));
    const result = compareWithRelease(m, tampered.slice(0, -1));
    const text = result.problems.join("\n");
    expect(text).toContain(`${m.files[0]!.name}: SHA-256 di rilis berbeda`);
    expect(text).toContain(`${m.files[1]!.name}: ukuran`);
    expect(text).toContain(`${m.files.at(-1)!.name}: tercantum di manifest tetapi tidak ada di rilis`);

    const unlisted = compareWithRelease(buildManifest(V, m.files.filter((f) => f.kind !== "deb")), assets);
    expect(unlisted.problems.join("\n")).toContain("linux-x64.deb: aset tak terduga");
    // Installer-shaped files outside the naming scheme are refused too, not ignored.
    for (const name of ["Character-Prompt-Studio-0.1.9-win-x64-setup.exe", "setup.exe", "Character-Prompt-Studio-0.2.0-win-x64-setup (1).exe"]) {
      expect(compareWithRelease(m, [...assets, { name, size: 1, digest: null }]).problems.join("\n")).toContain(`${name}: aset tak terduga`);
    }

    const noDigest = compareWithRelease(m, assets.map((a) => ({ ...a, digest: null })));
    expect(noDigest.problems).toEqual([]);
    expect(noDigest.needHashing).toHaveLength(m.files.length);
  });

  it("update-manifest.ts hashes the installers in a folder and skips other files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "manifest-"));
    dirs.push(dir);
    for (const name of INSTALLERS) writeFileSync(join(dir, name), `bytes of ${name}`);
    writeFileSync(join(dir, "latest.yml"), "version: 0.2.0");
    writeFileSync(join(dir, `Character-Prompt-Studio-${V}-win-x64-setup.exe.blockmap`), "x");
    const m = await manifestForDir(dir, V);
    expect(m.files).toHaveLength(INSTALLERS.length);
    const exe = m.files.find((f) => f.kind === "nsis")!;
    expect(exe).toEqual(fileFor(exe.name, `bytes of ${exe.name}`));
  });

  it("a signature over the serialized bytes verifies, and any edit breaks it", () => {
    const key = createKey();
    const bytes = Buffer.from(serializeManifest(manifest()));
    const sig = signDetached(bytes, key.privateKey);
    expect(verifyDetached(bytes, sig, [key.entry])?.id).toBe(key.entry.id);
    const edited = Buffer.from(bytes.toString("utf8").replace('"version": "0.2.0"', '"version": "0.2.1"'));
    expect(verifyDetached(edited, sig, [key.entry])).toBeNull();
  });

  it("asset snapshots ignore the signature but catch replaced, resized or re-hashed assets", () => {
    const base = [
      { id: 1, name: "a.zip", size: 10, digest: "sha256:aa" },
      { id: 2, name: "update-manifest.json", size: 5, digest: "sha256:bb" },
    ];
    const snap = assetSnapshot(base);
    expect(assetSnapshot([...base, { id: 3, name: "update-manifest.json.sig", size: 89, digest: null }])).toBe(snap);
    expect(assetSnapshot([...base].reverse())).toBe(snap);
    expect(assetSnapshot([{ ...base[0]!, id: 9 }, base[1]!])).not.toBe(snap);
    expect(assetSnapshot([{ ...base[0]!, size: 11 }, base[1]!])).not.toBe(snap);
    expect(assetSnapshot([base[0]!, { ...base[1]!, digest: "sha256:cc" }])).not.toBe(snap);
  });
});
