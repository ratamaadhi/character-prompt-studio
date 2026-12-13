import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createKey } from "../../scripts/release-keygen.ts";
import { signDetached } from "../../scripts/release-sign.ts";
import { RELEASE_DOWNLOAD_BASE, RELEASES_URL, UpdaterController, type NativeUpdater, type UpdaterDeps } from "./controller.ts";
import { APP_ID, buildManifest, classify, serializeManifest, type ManifestFile } from "./manifest.ts";
import { loadSettings, saveSettings } from "./settings.ts";

const V = "0.2.0";
const key = createKey();
const otherKey = createKey();
const BUNDLE = "Character Prompt Studio.app";

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const payload = (name: string) => Buffer.from(`installer bytes of ${name}`);

function entry(name: string): ManifestFile {
  const bytes = payload(name);
  return { name, ...classify(name, V)!, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

const NAMES = ["mac-arm64.zip", "mac-x64.zip", "win-x64-setup.exe", "linux-x64.AppImage", "linux-x64.deb"].map(
  (s) => `Character-Prompt-Studio-${V}-${s}`,
);

/** A fake GitHub: releases list, manifest, signature and installers served from memory. */
function fakeGitHub(opts: { signWith?: string; prerelease?: boolean } = {}) {
  const manifestText = serializeManifest(buildManifest(V, NAMES.map(entry)));
  const files = new Map<string, Buffer>([
    ["update-manifest.json", Buffer.from(manifestText)],
    ["update-manifest.json.sig", Buffer.from(`${signDetached(Buffer.from(manifestText), opts.signWith ?? key.privateKey)}\n`)],
    ...NAMES.map((n) => [n, payload(n)] as const),
  ]);
  const release = {
    tag_name: `v${V}`,
    draft: false,
    prerelease: opts.prerelease ?? true,
    html_url: `https://example.test/releases/v${V}`,
    assets: [...files].map(([name, bytes]) => ({ name, size: bytes.length, browser_download_url: `https://dl.test/${name}` })),
  };
  const requested: string[] = [];
  const fetch = vi.fn(async (url: string) => {
    requested.push(url);
    if (url === RELEASES_URL) return Response.json([release]);
    const body = files.get(url.replace("https://dl.test/", ""));
    return body ? new Response(new Uint8Array(body)) : new Response("missing", { status: 404 });
  });
  return { fetch, requested };
}

function setup(overrides: Partial<UpdaterDeps> = {}) {
  const root = mkdtempSync(join(tmpdir(), "updater-"));
  dirs.push(root);
  const apps = join(root, "Applications");
  mkdirSync(join(apps, BUNDLE, "Contents", "MacOS"), { recursive: true });
  const dataDir = join(root, "data");
  const gh = fakeGitHub();
  const launch = vi.fn(async () => undefined);
  const quit = vi.fn();
  // Fake ditto/plutil/codesign/xattr: "unpack" creates the staged bundle; plist answers come from it.
  const run = vi.fn(async (cmd: string, args: string[]) => {
    if (cmd.endsWith("ditto")) {
      mkdirSync(join(args[3]!, BUNDLE, "Contents"), { recursive: true });
      return { stdout: "" };
    }
    if (cmd.endsWith("plutil")) return { stdout: args[1] === "CFBundleIdentifier" ? APP_ID : V };
    return { stdout: "" };
  });
  const deps: UpdaterDeps = {
    current: "0.1.1",
    platform: "darwin",
    arch: "arm64",
    exePath: join(apps, BUNDLE, "Contents", "MacOS", "Character Prompt Studio"),
    env: {},
    dataDir,
    pid: 4242,
    packaged: true,
    fetch: gh.fetch,
    run,
    isWritable: () => true,
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    native: async () => {
      throw new Error("native updater not expected");
    },
    quit,
    keys: [key.entry],
    launch,
    ...overrides,
  };
  return { deps, apps, dataDir, launch, quit, run, gh, controller: new UpdaterController(deps) };
}

// The macOS path logic is POSIX; it only ever runs on a Mac.
const posix = process.platform !== "win32";
const old = (path: string) => utimesSync(path, new Date(0), new Date(0));

describe("UpdaterController", () => {
  it("does nothing outside a packaged app", async () => {
    const { controller, gh } = setup({ packaged: false });
    expect((await controller.check()).status.state).toBe("unsupported");
    expect(gh.fetch).not.toHaveBeenCalled();
  });

  it("stays idle when no newer signed release exists", async () => {
    const { controller } = setup({ current: "0.2.0" });
    const state = await controller.check();
    expect(state.status).toMatchObject({ state: "idle" });
  });

  it.runIf(posix)("macOS: downloads, verifies and stages the zip next to the bundle, then installs on request", async () => {
    const s = setup();
    const seen: string[] = [];
    s.controller.onChange((st) => seen.push(st.status.state));
    const state = await s.controller.check();
    expect(state.status).toEqual({ state: "ready", version: V, notesUrl: `https://example.test/releases/v${V}` });
    expect(seen).toEqual(expect.arrayContaining(["checking", "downloading", "ready"]));
    expect(s.gh.requested).toContain(`https://dl.test/Character-Prompt-Studio-${V}-mac-arm64.zip`);
    const staging = readdirSync(s.apps).filter((n) => n.startsWith(".cps-update-"));
    expect(staging).toHaveLength(1);

    // A second check does not download again.
    await s.controller.check();
    expect(s.gh.requested.filter((u) => u.endsWith(".zip"))).toHaveLength(1);

    expect(await s.controller.install()).toBe(true);
    expect(s.launch).toHaveBeenCalledWith(
      expect.objectContaining({ pid: 4242, bundlePath: join(s.apps, BUNDLE), expectedVersion: V, stagingDir: join(s.apps, staging[0]!) }),
    );
    expect(s.quit).toHaveBeenCalled();
    expect(loadSettings(s.dataDir).pending?.version).toBe(V);
    expect(s.launch.mock.calls[0]).toEqual([expect.objectContaining({ resultFile: join(s.dataDir, "updater-result.json") })]);

    // Single flight: a second click while installing starts nothing.
    expect(await s.controller.install()).toBe(false);
    expect(s.launch).toHaveBeenCalledTimes(1);
  });

  it.runIf(posix)("macOS: clears the pending install when the helper cannot be launched", async () => {
    const resume = vi.fn(async () => undefined);
    const beforeInstall = vi.fn(async () => resume);
    const launch = vi.fn(async () => { throw new Error("spawn failed"); });
    const s = setup({ beforeInstall, launch });
    await s.controller.check();
    expect(await s.controller.install()).toBe(false);
    expect(s.quit).not.toHaveBeenCalled();
    expect(beforeInstall).toHaveBeenCalledBefore(launch);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(loadSettings(s.dataDir).pending).toBeNull();
    expect(s.controller.state().status).toMatchObject({ state: "error" });
  });

  it("refuses a release signed by an untrusted key", async () => {
    const gh = fakeGitHub({ signWith: otherKey.privateKey });
    const s = setup({ fetch: gh.fetch });
    const state = await s.controller.check();
    expect(state.status).toMatchObject({ state: "error", message: "Tanda tangan pembaruan tidak sah." });
    expect(gh.requested.some((u) => u.endsWith(".zip"))).toBe(false);
    expect(await s.controller.install()).toBe(false);
  });

  it.runIf(posix)("macOS: falls back to manual when the app folder is not writable", async () => {
    const s = setup({ isWritable: () => false });
    const state = await s.controller.check();
    expect(state.status).toMatchObject({ state: "manual", version: V, url: `https://example.test/releases/v${V}` });
    expect(s.gh.requested.some((u) => u.endsWith(".zip"))).toBe(false);
  });

  it("Linux .deb: manual, with a link to the release", async () => {
    const s = setup({ platform: "linux", arch: "x64", exePath: "/usr/lib/prompt-studio/prompt-studio" });
    expect((await s.controller.check()).status).toMatchObject({ state: "manual", reason: expect.stringContaining(".deb") });
  });

  it("follows pre-releases by default only while on 0.x, and honours the setting", async () => {
    const s = setup();
    expect(s.controller.state().allowPrerelease).toBe(true);
    s.controller.setAllowPrerelease(false);
    expect((await s.controller.check()).status).toMatchObject({ state: "idle" });
    expect(setup({ current: "1.0.0" }).controller.state().allowPrerelease).toBe(false);
  });

  describe("Windows / AppImage via electron-updater", () => {
    function nativeServing(bytes: Buffer, dir: string) {
      return {
        download: vi.fn<NativeUpdater["download"]>(async (_v, _feed, progress) => {
          progress(50);
          const file = join(dir, "setup.exe");
          writeFileSync(file, bytes);
          return file;
        }),
        install: vi.fn<() => void>(),
      };
    }
    const exe = `Character-Prompt-Studio-${V}-win-x64-setup.exe`;

    it("becomes ready only when the downloaded file matches the signed manifest", async () => {
      const dir = mkdtempSync(join(tmpdir(), "native-"));
      dirs.push(dir);
      const native = nativeServing(payload(exe), dir);
      const s = setup({ platform: "win32", arch: "x64", exePath: "C:\\\\x\\\\app.exe", native: async () => native });
      expect((await s.controller.check()).status).toMatchObject({ state: "ready", version: V });
      expect(native.download).toHaveBeenCalledWith(V, `${RELEASE_DOWNLOAD_BASE}/v${V}`, expect.any(Function));
      expect(await s.controller.install()).toBe(true);
      expect(native.install).toHaveBeenCalled();
    });

    it("re-checks the installer before running it", async () => {
      const dir = mkdtempSync(join(tmpdir(), "native-"));
      dirs.push(dir);
      const native = nativeServing(payload(exe), dir);
      const s = setup({ platform: "win32", arch: "x64", exePath: "C:\\x\\app.exe", native: async () => native });
      await s.controller.check();
      writeFileSync(join(dir, "setup.exe"), Buffer.from("swapped after download"));
      expect(await s.controller.install()).toBe(false);
      expect(native.install).not.toHaveBeenCalled();
      expect(s.controller.state().status).toMatchObject({ state: "error", message: expect.stringContaining("berubah") });
      expect(loadSettings(s.dataDir).pending).toBeNull();
    });

    it("AppImage: manual when its folder is not writable", async () => {
      const native = { download: vi.fn<NativeUpdater["download"]>(), install: vi.fn<() => void>() };
      const s = setup({
        platform: "linux",
        arch: "x64",
        exePath: "/tmp/.mount_x/prompt-studio",
        env: { APPIMAGE: "/opt/apps/Character-Prompt-Studio.AppImage" },
        isWritable: (p) => p !== "/opt/apps",
        native: async () => native,
      });
      expect((await s.controller.check()).status).toMatchObject({ state: "manual", reason: expect.stringContaining("AppImage") });
      expect(native.download).not.toHaveBeenCalled();
    });

    it("refuses a downloaded file that differs from the manifest", async () => {
      const dir = mkdtempSync(join(tmpdir(), "native-"));
      dirs.push(dir);
      const native = nativeServing(Buffer.from("tampered!"), dir);
      const s = setup({ platform: "win32", arch: "x64", exePath: "C:\\\\x\\\\app.exe", native: async () => native });
      expect((await s.controller.check()).status).toMatchObject({ state: "error", message: expect.stringContaining("tidak cocok") });
      expect(await s.controller.install()).toBe(false);
    });
  });

  async function started(s: ReturnType<typeof setup>) {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
    try {
      await s.controller.start();
    } finally {
      s.controller.stop();
      vi.useRealTimers();
    }
  }
  const pendingV = { allowPrerelease: null, failedVersions: [], pending: { version: V, at: "2026-12-11T00:00:00Z" } };

  it.runIf(posix)("on start, skips a version the swap helper rolled back", async () => {
    const s = setup();
    saveSettings(s.dataDir, pendingV);
    writeFileSync(join(s.dataDir, "updater-result.json"), JSON.stringify({ version: V, outcome: "rolled-back" }));
    await started(s);
    expect(loadSettings(s.dataDir)).toMatchObject({ pending: null, failedVersions: [V] });
    expect(existsSync(join(s.dataDir, "updater-result.json"))).toBe(false);
    expect((await s.controller.check()).status).toMatchObject({ state: "idle" });
  });

  it("on start, offers the version again when the install never ran", async () => {
    const s = setup();
    saveSettings(s.dataDir, pendingV);
    await started(s);
    expect(loadSettings(s.dataDir)).toMatchObject({ pending: null, failedVersions: [] });
  });

  it.runIf(posix)("on start, removes only old, unmarked staging folders", async () => {
    const s = setup();
    for (const name of [".cps-update-old", ".cps-update-fresh", ".cps-update-keep"]) mkdirSync(join(s.apps, name));
    writeFileSync(join(s.apps, ".cps-update-keep", "KEEP"), "");
    old(join(s.apps, ".cps-update-old"));
    old(join(s.apps, ".cps-update-keep"));
    await started(s);
    expect(existsSync(join(s.apps, ".cps-update-old"))).toBe(false);
    expect(existsSync(join(s.apps, ".cps-update-fresh"))).toBe(true);
    expect(existsSync(join(s.apps, ".cps-update-keep"))).toBe(true);
  });

  it("on start, records a successful install", async () => {
    const s = setup({ current: V });
    saveSettings(s.dataDir, pendingV);
    await started(s);
    expect(loadSettings(s.dataDir)).toMatchObject({ pending: null, failedVersions: [] });
    expect(readFileSync(join(s.dataDir, "updater.json"), "utf8")).toContain('"pending": null');
  });
});
