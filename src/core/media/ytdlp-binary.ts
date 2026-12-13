import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as openpgp from "openpgp";
import { findExecutable, pathDirectories } from "../executable.ts";
import { runProcess } from "../runner/process.ts";
import { MediaError } from "./errors.ts";
import { YTDLP_KEY_FINGERPRINT, YTDLP_PUBLIC_KEY } from "./ytdlp-public-key.ts";

const API = "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest";
const DAY = 24 * 60 * 60 * 1000;
const trustedKey = openpgp.readKey({ armoredKey: YTDLP_PUBLIC_KEY }).then((key) => {
  if (key.getFingerprint().toLowerCase() !== YTDLP_KEY_FINGERPRINT) throw new Error("Unexpected yt-dlp signing key fingerprint");
  return key;
});
type Release = { tag_name: string; assets: Array<{ name: string; browser_download_url: string }> };
type Metadata = { version: string; checkedAt: string };
export interface BinaryOptions {
  dir: string;
  web?: boolean;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  arch?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  signal?: AbortSignal;
}

export function assetName(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string | undefined {
  if (platform === "darwin" && (arch === "x64" || arch === "arm64")) return "yt-dlp_macos";
  if (platform === "win32" && arch === "x64") return "yt-dlp.exe";
  if (platform === "win32" && arch === "arm64") return "yt-dlp_arm64.exe";
  if (platform === "linux" && arch === "x64") return "yt-dlp_linux";
  if (platform === "linux" && arch === "arm64") return "yt-dlp_linux_aarch64";
  return undefined;
}
function binaryPath(o: BinaryOptions) { return join(o.dir, o.platform === "win32" || (!o.platform && process.platform === "win32") ? "yt-dlp.exe" : "yt-dlp"); }
async function metadata(o: BinaryOptions): Promise<Metadata | undefined> {
  try { const m = JSON.parse(await readFile(join(o.dir, "yt-dlp.json"), "utf8")) as Metadata; return typeof m.version === "string" && typeof m.checkedAt === "string" ? m : undefined; } catch { return undefined; }
}
export async function resolveYtdlp(o: BinaryOptions): Promise<{ path: string; system: boolean } | undefined> {
  const platform = o.platform ?? process.platform;
  const env = o.env ?? process.env;
  if (o.web) {
    const system = await findExecutable("yt-dlp", pathDirectories(env, platform), env, platform);
    if (system) return { path: system, system: true };
  }
  const local = await findExecutable("yt-dlp", [o.dir], env, platform);
  return local ? { path: local, system: false } : undefined;
}
export async function status(o: BinaryOptions) {
  const [binary, meta] = await Promise.all([resolveYtdlp(o), metadata(o)]);
  let systemVersion: string | undefined;
  if (binary?.system) {
    try {
      const result = await runProcess({ command: binary.path, args: ["--version"], cwd: process.cwd(), env: o.env, signal: AbortSignal.timeout(5000) });
      if (result.exitCode === 0) systemVersion = result.stdout.trim() || undefined;
    } catch { /* A system executable may have disappeared. */ }
  }
  return { installed: Boolean(binary), ...(binary ? { path: binary.path, system: binary.system } : {}), ...(systemVersion ? { version: systemVersion } : {}), ...(!binary?.system && meta ? meta : {}) };
}
async function request(o: BinaryOptions, url: string): Promise<Response> {
  const response = await (o.fetch ?? fetch)(url, { signal: o.signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}
async function latest(o: BinaryOptions): Promise<Release> {
  const release = await (await request(o, API)).json() as Release;
  if (!release.tag_name || !Array.isArray(release.assets)) throw new Error("Invalid release metadata");
  return release;
}
/** Verify detached signed checksums. A separate key may be supplied by tests. */
export async function verifyChecksums(sums: Uint8Array, signature: Uint8Array, armoredKey = YTDLP_PUBLIC_KEY, fingerprint = YTDLP_KEY_FINGERPRINT): Promise<void> {
  const key = armoredKey === YTDLP_PUBLIC_KEY ? await trustedKey : await openpgp.readKey({ armoredKey });
  if (key.getFingerprint().toLowerCase() !== fingerprint.toLowerCase()) throw new Error("Unexpected signing key fingerprint");
  const result = await openpgp.verify({ message: await openpgp.createMessage({ binary: sums }), signature: await openpgp.readSignature({ binarySignature: signature }), verificationKeys: key, expectSigned: true, format: "binary" });
  if (!result.signatures.length) throw new Error("Missing signature");
  await result.signatures[0]!.verified;
}
/** Verify the signed list and the exact named asset before installation. */
export async function verifyAsset(sums: Uint8Array, signature: Uint8Array, asset: Uint8Array, name: string, key?: string, fingerprint?: string): Promise<void> {
  await verifyChecksums(sums, signature, key, fingerprint);
  const line = new TextDecoder().decode(sums).split(/\r?\n/).find((l) => l.slice(66).replace(/^\*/, "") === name);
  const expected = line?.slice(0, 64);
  if (!expected || !/^[a-f0-9]{64}$/i.test(expected) || createHash("sha256").update(asset).digest("hex") !== expected.toLowerCase()) throw new Error("Asset checksum mismatch or missing asset");
}
async function installRelease(o: BinaryOptions, release: Release): Promise<void> {
  const name = assetName(o.platform, o.arch);
  if (!name) throw new MediaError("ytdlp-unsupported", "Platform ini belum didukung oleh yt-dlp.");
  const find = (n: string) => { const a = release.assets.find((item) => item.name === n); if (!a) throw new Error(`Missing asset: ${n}`); return a.browser_download_url; };
  await mkdir(o.dir, { recursive: true, mode: 0o700 });
  const temp = join(o.dir, `.yt-dlp-${randomUUID()}.tmp`);
  try {
    const [sums, sig, asset] = await Promise.all(["SHA2-256SUMS", "SHA2-256SUMS.sig", name].map(async (n) => new Uint8Array(await (await request(o, find(n))).arrayBuffer())));
    if (!sums || !sig || !asset) throw new Error("Missing release data");
    await verifyAsset(sums, sig, asset, name);
    await writeFile(temp, asset, { mode: 0o755 });
    await chmod(temp, 0o755);
    await rename(temp, binaryPath(o));
    await writeMetadata(o, release.tag_name);
  } catch (cause) {
    if (o.signal?.aborted) throw o.signal.reason;
    throw new MediaError("ytdlp-unverified", "yt-dlp gagal diverifikasi atau diunduh.", { cause });
  } finally { await rm(temp, { force: true }); }
}
async function writeMetadata(o: BinaryOptions, version: string) {
  const temp = join(o.dir, `.yt-dlp-meta-${randomUUID()}.tmp`);
  try { await writeFile(temp, JSON.stringify({ version, checkedAt: (o.now ?? (() => new Date()))().toISOString() }), { mode: 0o600 }); await rename(temp, join(o.dir, "yt-dlp.json")); } finally { await rm(temp, { force: true }); }
}
export async function install(o: BinaryOptions): Promise<void> { await installRelease(o, await latest(o)); }
/** Install the latest release only when it is newer than the app-managed copy. Returns whether a new version was installed. */
export async function updateIfNewer(o: BinaryOptions): Promise<boolean> {
  const current = await status(o);
  if (!current.installed || current.system) return false;
  const release = await latest(o);
  if (current.installed && current.version && release.tag_name.localeCompare(current.version, "en", { numeric: true }) <= 0) {
    await writeMetadata(o, current.version);
    return false;
  }
  await installRelease(o, release);
  return true;
}
/** Check for a newer release at most once per day. */
export async function maybeUpdate(o: BinaryOptions): Promise<void> {
  const current = await status(o);
  if (!current.installed || current.system) return;
  if (current.installed && current.checkedAt && (o.now ?? (() => new Date()))().getTime() - Date.parse(current.checkedAt) < DAY) return;
  await updateIfNewer(o);
}
export async function remove(o: BinaryOptions): Promise<void> { await Promise.all([rm(binaryPath(o), { force: true }), rm(join(o.dir, "yt-dlp.json"), { force: true })]); }
