#!/usr/bin/env node
// Fetches LGPL ffmpeg + ffprobe for the desktop app into desktop/resources/ffmpeg/<platform>-<arch>/.
// Usage: node scripts/fetch-ffmpeg.mjs [--platform darwin|win32|linux] [--arch arm64|x64] [--force]
// Windows/Linux: pinned BtbN FFmpeg-Builds archives (SHA-256 verified).
// macOS: no trustworthy LGPL prebuilt exists, so we build the pinned official source
// (scripts/build-ffmpeg-macos.sh). See desktop/resources/ffmpeg/README.md.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = join(repoRoot, "desktop", "resources", "ffmpeg");

const BTBN_TAG = "autobuild-2026-12-09-12-43";
const BTBN_BASE = `https://github.com/BtbN/FFmpeg-Builds/releases/download/${BTBN_TAG}`;
const BTBN_BUILD = "n8.1.4-6-gb017be31ff";

/** Pinned sources. `release` is written to a marker file so re-runs are idempotent. */
export const TARGETS = {
  "win32-x64": {
    kind: "archive",
    release: `btbn-${BTBN_TAG}-${BTBN_BUILD}-win64-lgpl`,
    url: `${BTBN_BASE}/ffmpeg-${BTBN_BUILD}-win64-lgpl-8.1.zip`,
    sha256: "4969ec834ae09d175e339f8fa08c8a22ef789016a949c05dfaee7182d4d286e7",
    topDir: `ffmpeg-${BTBN_BUILD}-win64-lgpl-8.1`,
    binaries: ["ffmpeg.exe", "ffprobe.exe"],
  },
  "linux-x64": {
    kind: "archive",
    release: `btbn-${BTBN_TAG}-${BTBN_BUILD}-linux64-lgpl`,
    url: `${BTBN_BASE}/ffmpeg-${BTBN_BUILD}-linux64-lgpl-8.1.tar.xz`,
    sha256: "334bdbb655b5ecdd85bfeeda8881c279f8f483d897e9d448f102488974ecd52c",
    topDir: `ffmpeg-${BTBN_BUILD}-linux64-lgpl-8.1`,
    binaries: ["ffmpeg", "ffprobe"],
  },
  "darwin-arm64": { kind: "source-build", release: "ffmpeg-8.1.4-source-lgpl-minimal", arch: "arm64", binaries: ["ffmpeg", "ffprobe"] },
  "darwin-x64": { kind: "source-build", release: "ffmpeg-8.1.4-source-lgpl-minimal", arch: "x64", binaries: ["ffmpeg", "ffprobe"] },
};

const MARKER = ".release";

function parseArgs(argv) {
  const opts = { platform: process.platform, arch: process.arch, force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--platform") opts.platform = argv[++i];
    else if (a === "--arch") opts.arch = argv[++i];
    else if (a === "--force") opts.force = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { stdio: "inherit", ...options });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} exited with status ${res.status}`);
}

async function fetchArchive(target, stage) {
  const archive = join(stage, "archive");
  console.log(`Downloading ${target.url}`);
  await download(target.url, archive);
  const actual = await sha256File(archive);
  if (actual !== target.sha256) {
    throw new Error(`SHA-256 mismatch for ${target.url}\n  expected ${target.sha256}\n  actual   ${actual}`);
  }
  console.log("Checksum OK, extracting ffmpeg + ffprobe");
  const members = [...target.binaries.map((b) => `${target.topDir}/bin/${b}`), `${target.topDir}/LICENSE.txt`];
  // bsdtar (Windows 10+, macOS) reads zip and xz; GNU tar (Linux) reads tar.xz. Only the listed members are extracted.
  run("tar", ["-xf", archive, "-C", stage, ...members]);
  const extracted = join(stage, target.topDir);
  await rename(join(extracted, "LICENSE.txt"), join(stage, "LICENSE.txt"));
  for (const b of target.binaries) await rename(join(extracted, "bin", b), join(stage, b));
}

async function buildFromSource(target, stage) {
  if (process.platform !== "darwin") {
    throw new Error("macOS binaries can only be built on macOS (needs Xcode command line tools).");
  }
  run("bash", [join(repoRoot, "scripts", "build-ffmpeg-macos.sh"), target.arch, stage]);
}

async function main() {
  const { platform, arch, force } = parseArgs(process.argv.slice(2));
  const key = `${platform}-${arch}`;
  const target = TARGETS[key];
  if (!target) throw new Error(`No ffmpeg source for ${key}. Supported: ${Object.keys(TARGETS).join(", ")}`);

  const outDir = join(outputRoot, key);
  const markerPath = join(outDir, MARKER);
  const present = (await Promise.all(target.binaries.map((b) => exists(join(outDir, b))))).every(Boolean);
  if (!force && present && (await exists(markerPath)) && (await readFile(markerPath, "utf8")).trim() === target.release) {
    console.log(`ffmpeg ${target.release} already present in ${outDir}`);
    return;
  }

  await mkdir(outputRoot, { recursive: true });
  const stage = await mkdtemp(join(tmpdir(), `prompt-studio-ffmpeg-${key}-`));
  try {
    if (target.kind === "archive") await fetchArchive(target, stage);
    else await buildFromSource(target, stage);

    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    for (const b of target.binaries) {
      const dest = join(outDir, b);
      await copyFile(join(stage, b), dest);
      await chmod(dest, 0o755);
    }
    if (await exists(join(stage, "LICENSE.txt"))) await copyFile(join(stage, "LICENSE.txt"), join(outDir, "LICENSE.txt"));
    await writeFile(markerPath, `${target.release}\n`);
    console.log(`Installed ${target.binaries.join(" + ")} into ${outDir}`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
