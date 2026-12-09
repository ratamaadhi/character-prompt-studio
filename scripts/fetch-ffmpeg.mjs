#!/usr/bin/env node
// Provides LGPL ffmpeg + ffprobe for the desktop app in desktop/resources/ffmpeg/<platform>-<arch>/.
// Usage: node scripts/fetch-ffmpeg.mjs [--platform darwin|win32|linux] [--arch arm64|x64] [--force]
// Every target is built from the pinned official source tarball (SHA-256 verified, see
// scripts/ffmpeg-source.env) with the same minimal LGPL configuration:
//   darwin-*     scripts/build-ffmpeg-macos.sh     (on macOS, Xcode command line tools)
//   linux-x64    scripts/build-ffmpeg-portable.sh  (on Linux x64)
//   win32-x64    scripts/build-ffmpeg-portable.sh  (cross-compiled with mingw-w64, on Linux or macOS)
// If the target folder already holds a build with the current `.release` marker, nothing is rebuilt
// (CI restores prebuilt folders this way). See desktop/resources/ffmpeg/README.md.
import { spawnSync } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = join(repoRoot, "desktop", "resources", "ffmpeg");

/** Parses the plain KEY=VALUE pins shared with the shell build scripts. */
async function readSourcePins() {
  const text = await readFile(join(repoRoot, "scripts", "ffmpeg-source.env"), "utf8");
  const pins = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) pins[m[1]] = m[2];
  }
  return pins;
}

const pins = await readSourcePins();
const RELEASE = `ffmpeg-${pins.FFMPEG_VERSION}-source-lgpl-minimal-r${pins.FFMPEG_BUILD_REV}`;
const UNIX = ["ffmpeg", "ffprobe"];

/** Supported targets. `release` is written to a marker file so re-runs are idempotent. */
export const TARGETS = {
  "win32-x64": { script: "build-ffmpeg-portable.sh", args: ["win32-x64"], release: RELEASE, binaries: ["ffmpeg.exe", "ffprobe.exe"] },
  "linux-x64": { script: "build-ffmpeg-portable.sh", args: ["linux-x64"], release: RELEASE, binaries: UNIX },
  "darwin-arm64": { script: "build-ffmpeg-macos.sh", args: ["arm64"], release: RELEASE, binaries: UNIX },
  "darwin-x64": { script: "build-ffmpeg-macos.sh", args: ["x64"], release: RELEASE, binaries: UNIX },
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

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { stdio: "inherit", ...options });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} exited with status ${res.status}`);
}

function buildFromSource(target, stage, key) {
  const win = target.binaries[0].endsWith(".exe");
  if (process.platform === "win32") {
    throw new Error(
      `${key} cannot be built on a Windows host. Cross-compile it on Linux/macOS (needs mingw-w64) and ` +
        `copy the folder (including .release) into ${join(outputRoot, key)}; CI does exactly this.`,
    );
  }
  if (key.startsWith("darwin") && process.platform !== "darwin") {
    throw new Error("macOS binaries can only be built on macOS (needs Xcode command line tools).");
  }
  if (key === "linux-x64" && (process.platform !== "linux" || process.arch !== "x64")) {
    throw new Error("linux-x64 binaries are built on a Linux x64 host (use CI or a linux/amd64 container).");
  }
  if (win && process.platform === "darwin") {
    console.log("Cross-compiling for Windows from macOS: needs mingw-w64 (brew install mingw-w64 nasm).");
  }
  run("bash", [join(repoRoot, "scripts", target.script), ...target.args, stage]);
}

async function main() {
  const { platform, arch, force } = parseArgs(process.argv.slice(2));
  const key = `${platform}-${arch}`;
  const target = TARGETS[key];
  if (!target) throw new Error(`No ffmpeg build for ${key}. Supported: ${Object.keys(TARGETS).join(", ")}`);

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
    buildFromSource(target, stage, key);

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
