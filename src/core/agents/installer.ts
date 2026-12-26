// Installs Codex and Antigravity for users who have neither (D35). Each version lives in
// <dir>/<agent>/<version>/ and active.json names the one in use, so a failed update changes nothing.

import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { HttpError, latestGithubRelease, requestOk, type FetchOptions } from "../download.ts";
import { isExecutableFile } from "../executable.ts";
import { renameWhenUnlocked } from "../rename.ts";
import { runProcess } from "../runner/process.ts";
import type { ManagedAgentId } from "./account.ts";
import { AgentSetupError } from "./errors.ts";
import { assertIsolated } from "./isolation.ts";

/** In display order. */
export const MANAGED_AGENTS: readonly ManagedAgentId[] = ["antigravity", "codex"];

const ANTIGRAVITY_MANIFESTS = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";
/** Apple team that signs each program. */
const APPLE_TEAMS: Record<ManagedAgentId, string> = { codex: "2DC432GLL2", antigravity: "EQHXZ8M8AV" };

export interface InstallProgress {
  phase: "downloading" | "checking";
  receivedBytes: number;
  /** Undefined when the server does not say. */
  totalBytes?: number;
}

export interface InstallerOptions extends FetchOptions {
  /** Folder that holds every managed agent. */
  dir: string;
  platform?: NodeJS.Platform;
  arch?: string;
  onProgress?: (progress: InstallProgress) => void;
  /** Checks a new program before it becomes active. Tests replace it. */
  verifyProgram?: (id: ManagedAgentId, command: string, options: InstallerOptions) => Promise<void>;
}

export interface AgentRelease {
  version: string;
  url: string;
  algorithm: "sha256" | "sha512";
  checksum: string;
  /** How the program is packed; undefined = the download is the program. */
  packing?: "zst" | "tar.gz";
}

export interface InstalledAgent {
  version: string;
  path: string;
}

export function agentSupported(id: ManagedAgentId, platform: NodeJS.Platform = process.platform, arch: string = process.arch): boolean {
  if (arch !== "x64" && arch !== "arm64") return false;
  // Antigravity on Linux waits for its login test (docs/AGENT-SETUP-PLAN.md).
  return platform === "darwin" || platform === "win32" || (platform === "linux" && id === "codex");
}

/** Approximate download size in MB, to show before the user agrees to it. */
export function agentDownloadMb(id: ManagedAgentId, platform: NodeJS.Platform = process.platform): number {
  return id === "codex" ? 100 : platform === "win32" ? 335 : 120;
}

/** The newest official release for this device. */
export async function latestAgentRelease(id: ManagedAgentId, options: InstallerOptions): Promise<AgentRelease> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  if (!agentSupported(id, platform, arch)) throw new AgentSetupError("unsupported");
  try {
    const release = await (id === "codex" ? codexRelease : antigravityRelease)(platform, arch, options);
    // The version becomes a folder name.
    if (!/^\d+\.\d+\.\d+[\w.-]*$/.test(release.version)) throw new Error("Invalid agent version");
    if (!new RegExp(`^[a-f0-9]{${release.algorithm === "sha256" ? 64 : 128}}$`).test(release.checksum)) throw new Error("Invalid agent checksum");
    if (new URL(release.url).protocol !== "https:") throw new Error("Invalid agent download address");
    return release;
  } catch (cause) {
    options.signal?.throwIfAborted();
    const limited = id === "codex" && cause instanceof HttpError && (cause.status === 403 || cause.status === 429);
    throw new AgentSetupError(limited ? "rate-limited" : "download", { cause });
  }
}

async function codexRelease(platform: NodeJS.Platform, arch: string, options: FetchOptions): Promise<AgentRelease> {
  const os = platform === "darwin" ? "apple-darwin" : platform === "win32" ? "pc-windows-msvc.exe" : "unknown-linux-musl";
  const name = `codex-${arch === "arm64" ? "aarch64" : "x86_64"}-${os}.zst`;
  const release = await latestGithubRelease("openai/codex", options);
  const asset = release.assets.find((item) => item.name === name);
  if (!asset?.digest?.startsWith("sha256:")) throw new Error(`No verifiable ${name}`);
  return { version: release.tag_name.replace(/^rust-v/, ""), url: asset.browser_download_url, algorithm: "sha256", checksum: asset.digest.slice("sha256:".length), packing: "zst" };
}

async function antigravityRelease(platform: NodeJS.Platform, arch: string, options: FetchOptions): Promise<AgentRelease> {
  const target = `${platform === "win32" ? "windows" : platform}_${arch === "arm64" ? "arm64" : "amd64"}`;
  const manifest = await (await requestOk(`${ANTIGRAVITY_MANIFESTS}/${target}.json`, options)).json() as { version: string; url: string; sha512: string };
  return { version: manifest.version, url: manifest.url, algorithm: "sha512", checksum: manifest.sha512, ...(new URL(manifest.url).pathname.endsWith(".tar.gz") ? { packing: "tar.gz" as const } : {}) };
}

/** The version in use, or undefined when the app has not installed this agent. */
export async function installedAgent(id: ManagedAgentId, options: Pick<InstallerOptions, "dir" | "platform">): Promise<InstalledAgent | undefined> {
  try {
    const { version } = JSON.parse(await readFile(join(options.dir, id, "active.json"), "utf8")) as { version: string };
    const path = programPath(id, version, options);
    return await isExecutableFile(path, options.platform) ? { version, path } : undefined;
  } catch { return undefined; }
}

/** Paths of every agent the app installed, for `DetectOptions.managed`. */
export async function managedAgentPaths(dir: string): Promise<Partial<Record<ManagedAgentId, string>>> {
  const found = await Promise.all(MANAGED_AGENTS.map(async (id) => [id, (await installedAgent(id, { dir }))?.path] as const));
  return Object.fromEntries(found.filter(([, path]) => path));
}

/** Install or update to the latest release. The current version stays in use until the new one passes every check. */
export async function installAgent(id: ManagedAgentId, options: InstallerOptions): Promise<InstalledAgent> {
  const release = await latestAgentRelease(id, options);
  const current = await installedAgent(id, options);
  if (current?.version === release.version) return current;

  const root = join(options.dir, id);
  const staging = join(root, `.staging-${randomUUID()}`);
  const program = join(staging, programName(id, options.platform));
  await mkdir(staging, { recursive: true, mode: 0o700 });
  try {
    const received = await download(release, staging, program, options);
    options.onProgress?.({ phase: "checking", ...received });
    try {
      await (options.verifyProgram ?? verifyProgram)(id, program, options);
    } catch (cause) {
      throw cause instanceof AgentSetupError && cause.kind === "unverified" ? cause : new AgentSetupError("incompatible", { cause });
    }
    options.signal?.throwIfAborted();
    // A leftover folder of this version is not the active one, so it is incomplete.
    await rm(join(root, release.version), { recursive: true, force: true });
    await renameWhenUnlocked(staging, join(root, release.version));
    await writeActive(root, release.version);
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error instanceof AgentSetupError ? error : new AgentSetupError("download", { cause: error });
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
  await removeOtherVersions(root, release.version);
  return { version: release.version, path: programPath(id, release.version, options) };
}

/** Delete the program. Accounts live elsewhere and are kept. */
export async function removeAgent(id: ManagedAgentId, options: Pick<InstallerOptions, "dir">): Promise<void> {
  await rm(join(options.dir, id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

function programName(id: ManagedAgentId, platform: NodeJS.Platform = process.platform): string {
  return (id === "codex" ? "codex" : "agy") + (platform === "win32" ? ".exe" : "");
}

function programPath(id: ManagedAgentId, version: string, options: Pick<InstallerOptions, "dir" | "platform">): string {
  return join(options.dir, id, version, programName(id, options.platform));
}

/** Streams to disk (a Windows build is over 300 MB) and unpacks only after the checksum matches. */
async function download(release: AgentRelease, staging: string, program: string, options: InstallerOptions): Promise<Pick<InstallProgress, "receivedBytes" | "totalBytes">> {
  const response = await requestOk(release.url, options);
  if (!response.body) throw new Error("Empty download");
  const totalBytes = Number(response.headers.get("content-length")) || undefined;
  const hash = createHash(release.algorithm);
  let receivedBytes = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      receivedBytes += chunk.length;
      options.onProgress?.({ phase: "downloading", receivedBytes, totalBytes });
      done(null, chunk);
    },
  });
  const archive = release.packing ? `${program}.download` : program;
  await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), meter, createWriteStream(archive, { mode: 0o600 }), { signal: options.signal });
  if (hash.digest("hex") !== release.checksum) throw new AgentSetupError("unverified");

  if (release.packing === "zst") {
    await pipeline(createReadStream(archive), createZstdDecompress(), createWriteStream(program), { signal: options.signal });
  } else if (release.packing === "tar.gz") {
    await untarProgram(archive, staging, program, options.signal);
  }
  if (release.packing) await rm(archive);
  await chmod(program, 0o755);
  return { receivedBytes, totalBytes };
}

/** Only macOS and Linux builds are tarballs, and both systems ship `tar`. The archive holds one file. */
async function untarProgram(archive: string, staging: string, program: string, signal = new AbortController().signal): Promise<void> {
  const unpacked = join(staging, "unpacked");
  await mkdir(unpacked);
  const result = await runProcess({ command: "tar", args: ["-xzf", archive, "-C", unpacked], cwd: staging, signal });
  if (result.exitCode !== 0) throw new Error(`tar failed: ${result.stderr.trim()}`);
  const files = await readdir(unpacked);
  if (files.length !== 1) throw new Error(`Unexpected archive contents: ${files.join(", ")}`);
  await rename(join(unpacked, files[0]!), program);
  await rm(unpacked, { recursive: true });
}

async function verifyProgram(id: ManagedAgentId, command: string, options: InstallerOptions): Promise<void> {
  if (process.platform === "darwin") {
    const requirement = `=anchor apple generic and certificate leaf[subject.OU] = "${APPLE_TEAMS[id]}"`;
    const result = await runProcess({ command: "/usr/bin/codesign", args: ["--verify", "-R", requirement, command], cwd: options.dir, signal: options.signal ?? AbortSignal.timeout(60_000) });
    if (result.exitCode !== 0) throw new AgentSetupError("unverified", { cause: new Error(result.stderr.trim()) });
  }
  await assertIsolated(id, command, { dir: options.dir, signal: options.signal });
}

async function writeActive(root: string, version: string): Promise<void> {
  const temp = join(root, `.active-${randomUUID()}.tmp`);
  await writeFile(temp, JSON.stringify({ version }), { mode: 0o600 });
  await rename(temp, join(root, "active.json"));
}

/** Best effort: Windows keeps a program that is still running, and the next update removes it. */
async function removeOtherVersions(root: string, keep: string): Promise<void> {
  const entries = await readdir(root);
  await Promise.all(entries.filter((name) => name !== keep && name !== "active.json").map((name) => rm(join(root, name), { recursive: true, force: true }).catch(() => {})));
}
