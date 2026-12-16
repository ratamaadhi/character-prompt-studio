// macOS update steps (D18), Node-only so they can be tested without Electron: download the zip and
// check it against the signed manifest, unpack it next to the running bundle, check the staged bundle,
// and start the detached swap helper (mac-swap.ts). Commands go through an injectable runner.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DEFAULT_LOCALE, resolveLocale, type Locale } from "../../src/core/locale.ts";
import { APP_ID } from "./manifest.ts";
import { SWAP_SCRIPT, swapArgs } from "./mac-swap.ts";
import { bilingual, formatBilingual, type BilingualText } from "./messages.ts";

export type Runner = (cmd: string, args: string[]) => Promise<{ stdout: string }>;
export type Fetch = (url: string) => Promise<Response>;

export class InstallFailed extends Error {
  readonly bilingual?: BilingualText;
  constructor(message: string, text?: BilingualText) {
    super(message);
    this.name = "InstallFailed";
    if (text) this.bilingual = text;
  }
}

export function installError(text: BilingualText, locale: Locale = DEFAULT_LOCALE): InstallFailed {
  return new InstallFailed(formatBilingual(text, locale), text);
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
  localeInput: Locale = DEFAULT_LOCALE,
): Promise<void> {
  const locale = resolveLocale(localeInput);
  const res = await fetchImpl(url);
  if (!res.ok || !res.body) {
    throw installError(bilingual(`Unduhan pembaruan gagal (HTTP ${res.status}).`, `Update download failed (HTTP ${res.status}).`), locale);
  }
  const hash = createHash("sha256");
  let received = 0;
  let lastPercent = -1;
  const meter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      received += chunk.length;
      if (received > expected.size) {
        done(
          installError(
            bilingual(
              "Unduhan pembaruan lebih besar dari yang tercantum di manifest.",
              "Update download is larger than listed in the manifest.",
            ),
            locale,
          ),
        );
        return;
      }
      hash.update(chunk);
      const percent = Math.floor((received / expected.size) * 100);
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress?.(percent);
      }
      done(null, chunk);
    },
  });
  try {
    // One pipeline: a write error (disk full, permissions) rejects instead of hanging.
    await pipeline(
      Readable.fromWeb(res.body as import("node:stream/web").ReadableStream<Uint8Array>),
      meter,
      createWriteStream(dest, { mode: 0o600 }),
    );
    if (received !== expected.size) {
      throw installError(
        bilingual("Ukuran unduhan pembaruan tidak cocok dengan manifest.", "Update download size does not match the manifest."),
        locale,
      );
    }
    if (hash.digest("hex") !== expected.sha256) {
      throw installError(
        bilingual("Isi unduhan pembaruan tidak cocok dengan manifest.", "Update download contents do not match the manifest."),
        locale,
      );
    }
  } catch (err) {
    await rm(dest, { force: true });
    throw err instanceof InstallFailed
      ? err
      : installError(bilingual(`Unduhan pembaruan gagal: ${String(err)}`, `Update download failed: ${String(err)}`), locale);
  }
}

async function plistValue(run: Runner, bundle: string, key: string): Promise<string> {
  const { stdout } = await run("/usr/bin/plutil", ["-extract", key, "raw", join(bundle, "Contents", "Info.plist")]);
  return stdout.trim();
}

export async function verifyMacBundle(
  bundlePath: string,
  expected: { bundleName: string; expectedVersion: string },
  run: Runner,
  localeInput: Locale = DEFAULT_LOCALE,
): Promise<void> {
  const locale = resolveLocale(localeInput);
  let id: string;
  let version: string;
  try {
    id = await plistValue(run, bundlePath, "CFBundleIdentifier");
    version = await plistValue(run, bundlePath, "CFBundleShortVersionString");
  } catch {
    throw installError(
      bilingual(
        `Paket pembaruan tidak berisi ${expected.bundleName} yang valid.`,
        `Update package does not contain a valid ${expected.bundleName}.`,
      ),
      locale,
    );
  }
  if (id !== APP_ID) {
    throw installError(bilingual(`Paket pembaruan berisi app lain (${id}).`, `Update package contains a different app (${id}).`), locale);
  }
  if (version !== expected.expectedVersion) {
    throw installError(
      bilingual(
        `Paket pembaruan berisi versi ${version}, bukan ${expected.expectedVersion}.`,
        `Update package contains version ${version}, not ${expected.expectedVersion}.`,
      ),
      locale,
    );
  }
  try {
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundlePath]);
  } catch {
    throw installError(bilingual("Tanda tangan kode app pembaruan tidak valid.", "Update app code signature is invalid."), locale);
  }
}

/**
 * Unpacks the zip into `stagingDir` (same volume as the bundle, so the swap is a rename) and checks
 * the result: same bundle name, this app's bundle id, the expected version, a valid signature. Removes
 * the quarantine flag (a download by the app normally has none) and the zip. Returns the staged bundle.
 */
export async function stageMacUpdate(
  input: { zipPath: string; stagingDir: string; bundleName: string; expectedVersion: string },
  run: Runner,
  localeInput: Locale = DEFAULT_LOCALE,
): Promise<string> {
  const locale = resolveLocale(localeInput);
  try {
    await run("/usr/bin/ditto", ["-x", "-k", input.zipPath, input.stagingDir]);
  } catch (err) {
    throw installError(
      bilingual(`Paket pembaruan tidak bisa dibuka: ${String(err)}`, `Update package could not be extracted: ${String(err)}`),
      locale,
    );
  }
  await rm(input.zipPath, { force: true });
  const staged = join(input.stagingDir, input.bundleName);
  await verifyMacBundle(staged, { bundleName: input.bundleName, expectedVersion: input.expectedVersion }, run, locale);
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
  resultFile: string;
}): Promise<void> {
  const script = join(input.stagingDir, "swap.sh");
  await writeFile(script, SWAP_SCRIPT, { mode: 0o700 });
  const child = spawn("/bin/sh", [script, ...swapArgs(input)], { detached: true, stdio: "ignore" });
  child.unref();
}

export function bundleNameOf(bundlePath: string): string {
  return basename(bundlePath);
}
