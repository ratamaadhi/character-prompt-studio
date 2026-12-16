import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { APP_ID } from "./manifest.ts";
import { InstallFailed, downloadVerified, stageMacUpdate, type Runner } from "./mac-install.ts";
import { SWAP_SCRIPT, swapArgs } from "./mac-swap.ts";

const exec = promisify(execFile);
const realRun: Runner = async (cmd, args) => ({ stdout: (await exec(cmd, args)).stdout });
const darwin = process.platform === "darwin";

let dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "mac-install-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

/** A minimal bundle: Info.plist + an executable script. */
function fakeBundle(path: string, version: string, opts: { id?: string; exe?: boolean } = {}) {
  mkdirSync(join(path, "Contents", "MacOS"), { recursive: true });
  writeFileSync(
    join(path, "Contents", "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>App</string>
<key>CFBundleIdentifier</key><string>${opts.id ?? APP_ID}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
</dict></plist>`,
  );
  if (opts.exe !== false) {
    writeFileSync(join(path, "Contents", "MacOS", "App"), "#!/bin/sh\n");
    chmodSync(join(path, "Contents", "MacOS", "App"), 0o755);
  }
}

const versionOf = (bundle: string) =>
  spawnSync("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", join(bundle, "Contents", "Info.plist")], { encoding: "utf8" }).stdout.trim();

function responseOf(bytes: Buffer, status = 200): Response {
  return new Response(new Blob([new Uint8Array(bytes)]).stream(), { status });
}

describe("downloadVerified", () => {
  const body = Buffer.from("x".repeat(5000));
  const expected = { size: body.length, sha256: createHash("sha256").update(body).digest("hex") };

  it("writes the file and reports progress up to 100%", async () => {
    const dest = join(tempDir(), "u.zip");
    const seen: number[] = [];
    await downloadVerified("u", dest, expected, async () => responseOf(body), (p) => seen.push(p));
    expect(readFileSync(dest)).toEqual(body);
    expect(seen.at(-1)).toBe(100);
  });

  it.each([
    ["a different body", Buffer.from("y".repeat(5000)), /do not match/],
    ["a shorter body", body.subarray(0, 10), /size does not match/i],
    ["a larger body", Buffer.concat([body, Buffer.from("extra")]), /larger than/],
  ])("rejects %s and leaves no file", async (_label, served, message) => {
    const dest = join(tempDir(), "u.zip");
    await expect(downloadVerified("u", dest, expected, async () => responseOf(served))).rejects.toThrow(message);
    expect(existsSync(dest)).toBe(false);
  });

  it("supports Indonesian error copy when locale is id", async () => {
    const dest = join(tempDir(), "u.zip");
    await expect(downloadVerified("u", dest, expected, async () => responseOf(Buffer.from("y".repeat(5000))), undefined, "id")).rejects.toThrow(/tidak cocok/);
  });

  it("rejects an HTTP error", async () => {
    await expect(downloadVerified("u", join(tempDir(), "u.zip"), expected, async () => responseOf(body, 404))).rejects.toBeInstanceOf(InstallFailed);
  });

  it("rejects (does not hang) when the file cannot be written", async () => {
    await expect(downloadVerified("u", join(tempDir(), "missing", "u.zip"), expected, async () => responseOf(body))).rejects.toBeInstanceOf(InstallFailed);
  });
});

describe.skipIf(!darwin)("stageMacUpdate (macOS)", () => {
  // codesign cannot sign these script-only bundles; its result is simulated, everything else is real.
  const runWithCodesign = (ok: boolean): Runner => async (cmd, args) => {
    if (cmd.endsWith("codesign")) {
      if (!ok) throw new Error("invalid signature");
      return { stdout: "" };
    }
    return realRun(cmd, args);
  };

  async function zipOf(version: string, opts?: { id?: string }) {
    const dir = tempDir();
    fakeBundle(join(dir, "src", "Character Prompt Studio.app"), version, opts);
    const zipPath = join(dir, "u.zip");
    await exec("/usr/bin/ditto", ["-c", "-k", "--keepParent", join(dir, "src", "Character Prompt Studio.app"), zipPath]);
    const stagingDir = join(dir, "stage");
    mkdirSync(stagingDir);
    return { zipPath, stagingDir };
  }

  it("unpacks and accepts the expected bundle, removing the zip", async () => {
    const { zipPath, stagingDir } = await zipOf("0.2.0");
    const staged = await stageMacUpdate({ zipPath, stagingDir, bundleName: "Character Prompt Studio.app", expectedVersion: "0.2.0" }, runWithCodesign(true));
    expect(versionOf(staged)).toBe("0.2.0");
    expect(existsSync(zipPath)).toBe(false);
  });

  it.each([
    ["another version", "0.2.1", {}, true, /version 0\.2\.1/],
    ["another app", "0.2.0", { id: "com.example.other" }, true, /different app/],
    ["a bad signature", "0.2.0", {}, false, /code signature is invalid/],
  ])("refuses %s", async (_label, version, opts, signed, message) => {
    const { zipPath, stagingDir } = await zipOf(version, opts);
    await expect(
      stageMacUpdate({ zipPath, stagingDir, bundleName: "Character Prompt Studio.app", expectedVersion: "0.2.0" }, runWithCodesign(signed)),
    ).rejects.toThrow(message);
  });
});

describe.skipIf(!darwin)("swap helper script (macOS)", () => {
  function setup(newVersion: string, opts: { exe?: boolean } = {}) {
    const dir = tempDir();
    const app = join(dir, "Applications", "Character Prompt Studio.app");
    fakeBundle(app, "0.1.0");
    writeFileSync(join(app, "Contents", "marker"), "old");
    const stage = join(dir, "Applications", ".cps-update-x");
    const staged = join(stage, "Character Prompt Studio.app");
    fakeBundle(staged, newVersion, opts);
    const script = join(dir, "swap.sh");
    writeFileSync(script, SWAP_SCRIPT, { mode: 0o700 });
    const opened = join(dir, "opened.txt");
    const fakeOpen = join(dir, "fake-open.sh");
    writeFileSync(fakeOpen, `#!/bin/sh\necho "$@" > "${opened}"\n`, { mode: 0o700 });
    const log = join(dir, "swap.log");
    const result = join(dir, "updater-result.json");
    return { app, stage, staged, script, opened, fakeOpen, log, result };
  }

  async function runSwap(s: ReturnType<typeof setup>, pid: number) {
    const args = swapArgs({ pid, bundlePath: s.app, stagedBundlePath: s.staged, stagingDir: s.stage, expectedVersion: "0.2.0", logFile: s.log, resultFile: s.result });
    await exec("/bin/sh", [s.script, ...args], { env: { ...process.env, SWAP_OPEN: s.fakeOpen, SWAP_SETTLE: "0" } }).catch(() => undefined);
  }
  const outcomeOf = (s: ReturnType<typeof setup>) => (JSON.parse(readFileSync(s.result, "utf8")) as { outcome: string }).outcome;

  it("waits for the app to exit, swaps, relaunches and cleans up", async () => {
    const s = setup("0.2.0");
    const sleeper = spawnSync("/bin/sh", ["-c", "sleep 0.5 & echo $!"], { encoding: "utf8" });
    const pid = Number(sleeper.stdout.trim());
    await runSwap(s, pid);
    expect(versionOf(s.app)).toBe("0.2.0");
    expect(existsSync(join(s.app, "Contents", "marker"))).toBe(false);
    expect(existsSync(s.stage)).toBe(false);
    expect(readFileSync(s.opened, "utf8").trim()).toBe(`-n ${s.app}`);
    expect(readFileSync(s.log, "utf8")).toContain("swap ok");
    expect(outcomeOf(s)).toBe("installed");
  });

  it.each([
    ["a missing executable", "0.2.0", { exe: false }],
    ["an unexpected version", "0.3.0", {}],
  ])("rolls back on %s and relaunches the old app", async (_label, version, opts) => {
    const s = setup(version, opts);
    await runSwap(s, 999999);
    expect(versionOf(s.app)).toBe("0.1.0");
    expect(readFileSync(join(s.app, "Contents", "marker"), "utf8")).toBe("old");
    expect(existsSync(s.stage)).toBe(false);
    expect(readFileSync(s.opened, "utf8").trim()).toBe(`-n ${s.app}`);
    expect(readFileSync(s.log, "utf8")).toContain("restoring");
    expect(outcomeOf(s)).toBe("rolled-back");
  });

  it("keeps the previous app and does not relaunch when restoring fails", async () => {
    const s = setup("0.3.0");
    // A file where the rejected bundle would go makes the restore sequence fail midway.
    writeFileSync(join(s.stage, "rejected.app"), "");
    await runSwap(s, 999999);
    expect(outcomeOf(s)).toBe("restore-failed");
    expect(existsSync(join(s.stage, "KEEP"))).toBe(true);
    expect(readFileSync(join(s.stage, "previous.app", "Contents", "marker"), "utf8")).toBe("old");
    expect(existsSync(s.opened)).toBe(false);
    expect(readFileSync(s.log, "utf8")).toContain("RESTORE FAILED");
  });

  it("keeps paths with spaces and quotes intact", async () => {
    const s = setup("0.2.0");
    // The bundle path already has spaces; the script must not split or evaluate it.
    expect(s.app).toContain(" ");
    await runSwap(s, 999999);
    expect(versionOf(s.app)).toBe("0.2.0");
  });
});
