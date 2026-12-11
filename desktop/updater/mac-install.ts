// macOS update steps (D18), Node-only so they can be tested without Electron: download the zip and
// check it against the signed manifest, unpack it next to the running bundle, check the staged bundle,
// and start the detached swap helper (mac-swap.ts). Commands go through an injectable runner.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { APP_ID } from "./manifest.ts";
import { SWAP_SCRIPT, swapArgs } from "./mac-swap.ts";

export type Runner = (cmd: string, args: string[]) => Promise<{ stdout: string }>;
export type Fetch = (url: string) => Promise<Response>;

export class InstallFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallFailed";
  }
}

/**
 * Streams `url` to `dest`, refusing anything larger than the expected size, and checks the size and
 * SHA-256 against the signed manifest. The file is removed when anything does not match.
 */
export async function downloadVerified(
  url: string,
  dest: string,
  expected: { size: number; sha256: string },
  fetchImpl: Fetch,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const res = await fetchImpl(url);
  if (!res.ok || !res.body) throw new InstallFailed(`Unduhan pembaruan gagal (HTTP ${res.status}).`);
  const hash = createHash("sha256");
  let received = 0;
  let lastPercent = -1;
  const out = createWriteStream(dest, { mode: 0o600 });
  const counter = new Writable({
    write(chunk: Buffer, _enc, done) {
      received += chunk.length;
      if (received > expected.size) {
        done(new InstallFailed("Unduhan pembaruan lebih besar dari yang tercantum di manifest."));
        return;
      }
      hash.update(chunk);
      const percent = Math.floor((received / expected.size) * 100);
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress?.(percent);
      }
      if (!out.write(chunk)) out.once("drain", () => done());
      else done();
    },
    final(done) {
      out.end(done);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream<Uint8Array>), counter);
    if (received !== expected.size) throw new InstallFailed("Ukuran unduhan pembaruan tidak cocok dengan manifest.");
    if (hash.digest("hex") !== expected.sha256) throw new InstallFailed("Isi unduhan pembaruan tidak cocok dengan manifest.");
  } catch (err) {
    out.destroy();
    await rm(dest, { force: true });
    throw err instanceof InstallFailed ? err : new InstallFailed(`Unduhan pembaruan terputus: ${String(err)}`);
  }
}

async function plistValue(run: Runner, bundle: string, key: string): Promise<string> {
  const { stdout } = await run("/usr/bin/plutil", ["-extract", key, "raw", join(bundle, "Contents", "Info.plist")]);
  return stdout.trim();
}

/**
 * Unpacks the zip into `stagingDir` (same volume as the bundle, so the swap is a rename) and checks
 * the result: same bundle name, this app's bundle id, the expected version, a valid signature. Removes
 * the quarantine flag (a download by the app normally has none) and the zip. Returns the staged bundle.
 */
export async function stageMacUpdate(
  input: { zipPath: string; stagingDir: string; bundleName: string; expectedVersion: string },
  run: Runner,
): Promise<string> {
  try {
    await run("/usr/bin/ditto", ["-x", "-k", input.zipPath, input.stagingDir]);
  } catch (err) {
    throw new InstallFailed(`Paket pembaruan tidak bisa dibuka: ${String(err)}`);
  }
  await rm(input.zipPath, { force: true });
  const staged = join(input.stagingDir, input.bundleName);
  let id: string;
  let version: string;
  try {
    id = await plistValue(run, staged, "CFBundleIdentifier");
    version = await plistValue(run, staged, "CFBundleShortVersionString");
  } catch {
    throw new InstallFailed(`Paket pembaruan tidak berisi ${input.bundleName} yang valid.`);
  }
  if (id !== APP_ID) throw new InstallFailed(`Paket pembaruan berisi app lain (${id}).`);
  if (version !== input.expectedVersion) {
    throw new InstallFailed(`Paket pembaruan berisi versi ${version}, bukan ${input.expectedVersion}.`);
  }
  try {
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", staged]);
  } catch {
    throw new InstallFailed("Tanda tangan kode app pembaruan tidak valid.");
  }
  await run("/usr/bin/xattr", ["-dr", "com.apple.quarantine", staged]).catch(() => undefined);
  return staged;
}

/** Writes the swap helper into the staging folder and starts it detached; the caller then quits. */
export async function launchSwap(input: {
  pid: number;
  bundlePath: string;
  stagedBundlePath: string;
  stagingDir: string;
  expectedVersion: string;
  logFile: string;
}): Promise<void> {
  const script = join(input.stagingDir, "swap.sh");
  await writeFile(script, SWAP_SCRIPT, { mode: 0o700 });
  const child = spawn("/bin/sh", [script, ...swapArgs(input)], { detached: true, stdio: "ignore" });
  child.unref();
}

export function bundleNameOf(bundlePath: string): string {
  return basename(bundlePath);
}
