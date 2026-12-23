import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildManifest, classify, serializeManifest, type ManifestFile } from "../desktop/updater/manifest.ts";
import { planDownloads, websiteNotes } from "./publish-downloads.ts";
import { createKey } from "./release-keygen.ts";
import { signDetached } from "./release-sign.ts";

const V = "0.8.0";
const NAMES = [
  "mac-arm64.zip",
  "mac-x64.zip",
  "mac-arm64.dmg",
  "mac-x64.dmg",
  "win-x64-setup.exe",
  "linux-x64.AppImage",
  "linux-x64.deb",
].map((suffix) => `Character-Prompt-Studio-${V}-${suffix}`);

function fileFor(name: string): ManifestFile {
  const bytes = Buffer.from(name);
  return { name, ...classify(name, V)!, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function setup() {
  const key = createKey();
  const files = NAMES.map(fileFor);
  const manifestBytes = Buffer.from(serializeManifest(buildManifest(V, files)));
  const local = new Map(files.map((f) => [f.name, { size: f.size, sha256: f.sha256 }]));
  return {
    key,
    local,
    input: {
      manifestBytes,
      signatureText: signDetached(manifestBytes, key.privateKey),
      release: { tagName: `v${V}`, body: "Notes", publishedAt: "2026-12-22T10:00:00Z" },
      local,
      currentVersion: "0.7.1" as string | null,
      keys: [key.entry],
    },
  };
}

describe("planDownloads", () => {
  it("lists the five website installers from a signed release", () => {
    const { input } = setup();
    const plan = planDownloads(input);
    expect(plan.publish).toBe(true);
    if (!plan.publish) return;
    expect(plan.latest.version).toBe(V);
    expect(plan.latest.files["mac-arm64"].name).toBe(`Character-Prompt-Studio-${V}-mac-arm64.dmg`);
    expect(plan.latest.files["win-x64"].name).toBe(`Character-Prompt-Studio-${V}-win-x64-setup.exe`);
    expect(plan.latest.files["linux-deb"].name).toBe(`Character-Prompt-Studio-${V}-linux-x64.deb`);
    expect(plan.upload).toHaveLength(5);
    expect(plan.upload.some((name) => name.endsWith(".zip"))).toBe(false);
  });

  it("refuses a manifest signed by an untrusted key", () => {
    const { input } = setup();
    expect(() => planDownloads({ ...input, keys: [createKey().entry] })).toThrow(/does not verify/);
  });

  it("refuses an installer that differs from the manifest", () => {
    const { input, local } = setup();
    const name = `Character-Prompt-Studio-${V}-win-x64-setup.exe`;
    local.set(name, { ...local.get(name)!, sha256: "0".repeat(64) });
    expect(() => planDownloads(input)).toThrow(/does not match the signed manifest/);
  });

  it("refuses a missing installer and a tag that names another version", () => {
    const { input, local } = setup();
    expect(() => planDownloads({ ...input, release: { ...input.release, tagName: "v0.8.1" } })).toThrow(/does not match tag/);
    local.delete(`Character-Prompt-Studio-${V}-linux-x64.deb`);
    expect(() => planDownloads(input)).toThrow(/was not downloaded/);
  });

  it("skips when the bucket holds a newer version and publishes the same version again", () => {
    const { input } = setup();
    expect(planDownloads({ ...input, currentVersion: "0.9.0" }).publish).toBe(false);
    expect(planDownloads({ ...input, currentVersion: V }).publish).toBe(true);
    expect(planDownloads({ ...input, currentVersion: null }).publish).toBe(true);
  });
});

describe("websiteNotes", () => {
  it("drops links, contributor credits and the changelog line", () => {
    const body = [
      "## What's Changed",
      "* Keep repository links out of the app (D30) by @someone in https://github.com/o/r/pull/57",
      "* See [the guide](https://github.com/o/r/blob/main/docs/x.md)",
      "",
      "## New Contributors",
      "* @someone made their first contribution in https://github.com/o/r/pull/1",
      "",
      "**Full Changelog**: https://github.com/o/r/compare/v0.7.1...v0.8.0",
    ].join("\n");
    const notes = websiteNotes(body);
    expect(notes).toBe("## What's Changed\n* Keep repository links out of the app (D30)\n* See the guide");
    expect(notes).not.toMatch(/github|@someone/);
  });

  it("keeps only the user-facing section when the release has one", () => {
    const body = "Intro\r\n\r\n## Yang baru di 0.8.1\r\n\r\n- **Mac:** satu\r\n- Dua\r\n\r\n## Unduh\r\n\r\nTabel\r\n\r\n## What's Changed\r\n* PR";
    expect(websiteNotes(body)).toBe("- **Mac:** satu\n- Dua");
    expect(websiteNotes("## Yang baru di 0.8.1\n\n- Satu")).toBe("- Satu");
  });

  it("finds the section for the current version in the release notes template", () => {
    const template = readFileSync(".github/release-notes.md", "utf8");
    const { version } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(template).toContain(`\n## Yang baru di ${version}\n`);
    expect(websiteNotes(template)).toMatch(/^- /);
    expect(websiteNotes(template)).not.toMatch(/## |Unduh/);
  });
});
