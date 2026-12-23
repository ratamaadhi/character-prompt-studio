#!/usr/bin/env node
// Prepares the website's download bucket for a published release (D31). Checks the signed update
// manifest, checks the website installers against it, and writes latest.json plus the list of files
// to upload. The workflow then uploads with the AWS CLI (R2's S3 API) and removes the older files.
//   node scripts/publish-downloads.ts --dir release --release release.json --current current.json --out out
// release.json is `gh release view <tag> --json tagName,body,publishedAt`; current.json is the
// bucket's latest.json, or missing on the first upload.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { TRUSTED_KEYS, verifyDetached, type TrustedKey } from "../desktop/updater/keys.ts";
import { MANIFEST_FILE, SIGNATURE_FILE, parseManifest, type ManifestFile } from "../desktop/updater/manifest.ts";
import { compareVersions } from "../desktop/updater/version.ts";
import { releaseNotesText } from "../src/lib/update-status.ts";

/** The website's names for the installers it offers (prompt-studio-web src/server/downloads.ts). */
export const WEBSITE_FILES = [
  { platform: "mac-arm64", match: { platform: "darwin", arch: "arm64", kind: "dmg" } },
  { platform: "mac-x64", match: { platform: "darwin", arch: "x64", kind: "dmg" } },
  { platform: "win-x64", match: { platform: "win32", arch: "x64", kind: "nsis" } },
  { platform: "linux-appimage", match: { platform: "linux", arch: "x64", kind: "appimage" } },
  { platform: "linux-deb", match: { platform: "linux", arch: "x64", kind: "deb" } },
] as const;

export type WebsitePlatform = (typeof WEBSITE_FILES)[number]["platform"];

export interface LatestJson {
  version: string;
  publishedAt: string;
  notes: string;
  files: Record<WebsitePlatform, { name: string; size: number }>;
}

export interface ReleaseInfo {
  tagName: string;
  body: string;
  publishedAt: string;
}

/** The body of the "## Yang baru di X.Y.Z" section, or null for releases before 0.8.1, which have none. */
function whatsNew(body: string): string | null {
  return /^## Yang baru di .*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(body.replace(/\r\n/g, "\n"))?.[1] ?? null;
}

/**
 * Release notes for the website (D31): the "Yang baru" section, since the page has its own download and
 * install guide. Like the app's text (D30) it has no links, and no GitHub contributor credits
 * ("by @user in", "made their first contribution"), so no account or repository is named.
 */
export function websiteNotes(body: string): string {
  return releaseNotesText(whatsNew(body) ?? body)
    .split("\n")
    .filter((line) => !/^#+\s*new contributors\s*$/i.test(line) && !/made their first contribution/i.test(line))
    .map((line) => line.replace(/\s+by @[\w-]+(?:\s+in)?\s*$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type Plan =
  | { publish: false; reason: string }
  | { publish: true; latest: LatestJson; upload: string[] };

/**
 * Decides what to publish. Throws when the release cannot be trusted (bad signature, a file that does
 * not match the manifest); returns publish: false when the bucket already holds a newer version.
 * An equal version publishes again, so a failed run can be repeated.
 */
export function planDownloads(input: {
  manifestBytes: Uint8Array;
  signatureText: string;
  release: ReleaseInfo;
  /** Size and SHA-256 of each downloaded installer, by file name. */
  local: ReadonlyMap<string, { size: number; sha256: string }>;
  currentVersion: string | null;
  keys?: readonly TrustedKey[];
}): Plan {
  if (!verifyDetached(input.manifestBytes, input.signatureText, input.keys ?? TRUSTED_KEYS)) {
    throw new Error(`${SIGNATURE_FILE} does not verify with a trusted release key`);
  }
  const manifest = parseManifest(new TextDecoder().decode(input.manifestBytes));
  if (`v${manifest.version}` !== input.release.tagName) {
    throw new Error(`Manifest version ${manifest.version} does not match tag ${input.release.tagName}`);
  }
  if (input.currentVersion && compareVersions(input.currentVersion, manifest.version) > 0) {
    return { publish: false, reason: `the bucket already holds ${input.currentVersion}, newer than ${manifest.version}` };
  }
  const files = {} as LatestJson["files"];
  for (const { platform, match } of WEBSITE_FILES) {
    const file = manifest.files.find(
      (f: ManifestFile) => f.platform === match.platform && f.arch === match.arch && f.kind === match.kind,
    );
    if (!file) throw new Error(`The manifest lists no ${platform} installer`);
    const local = input.local.get(file.name);
    if (!local) throw new Error(`${file.name} was not downloaded`);
    if (local.size !== file.size || local.sha256 !== file.sha256) {
      throw new Error(`${file.name} does not match the signed manifest`);
    }
    files[platform] = { name: file.name, size: file.size };
  }
  return {
    publish: true,
    latest: { version: manifest.version, publishedAt: input.release.publishedAt, notes: websiteNotes(input.release.body), files },
    upload: Object.values(files).map((f) => f.name),
  };
}

async function hashFile(path: string): Promise<{ size: number; sha256: string }> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { size: statSync(path).size, sha256: hash.digest("hex") };
}

function currentVersion(path: string): string | null {
  if (!existsSync(path)) return null;
  try {
    const version: unknown = JSON.parse(readFileSync(path, "utf8")).version;
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

async function main() {
  const { values } = parseArgs({
    options: { dir: { type: "string" }, release: { type: "string" }, current: { type: "string" }, out: { type: "string" } },
  });
  if (!values.dir || !values.release || !values.current || !values.out) {
    throw new Error("Usage: publish-downloads.ts --dir <dir> --release <json> --current <json> --out <dir>");
  }
  const release = JSON.parse(readFileSync(values.release, "utf8")) as ReleaseInfo;
  const local = new Map<string, { size: number; sha256: string }>();
  const manifestBytes = readFileSync(join(values.dir, MANIFEST_FILE));
  const manifest = parseManifest(new TextDecoder().decode(manifestBytes));
  for (const f of manifest.files) {
    const path = join(values.dir, f.name);
    if (existsSync(path)) local.set(f.name, await hashFile(path));
  }
  const plan = planDownloads({
    manifestBytes,
    signatureText: readFileSync(join(values.dir, SIGNATURE_FILE), "utf8"),
    release,
    local,
    currentVersion: currentVersion(values.current),
  });
  const output = process.env.GITHUB_OUTPUT;
  if (!plan.publish) {
    console.log(`Skipping: ${plan.reason}`);
    if (output) appendFileSync(output, "publish=false\n");
    return;
  }
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, "latest.json"), `${JSON.stringify(plan.latest, null, 2)}\n`);
  writeFileSync(join(values.out, "upload.txt"), `${plan.upload.join("\n")}\n`);
  console.log(`Publishing ${plan.latest.version}: ${plan.upload.join(", ")}`);
  if (output) appendFileSync(output, "publish=true\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
