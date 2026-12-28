import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createKey } from "../../scripts/release-keygen.ts";
import { signDetached } from "../../scripts/release-sign.ts";
import { LATEST_STABLE_MANIFEST_URL, PUBLIC_FEED_URL, RELEASE_DOWNLOAD_BASE, RELEASES_URL, UpdaterController, type NativeUpdater, type UpdaterDeps } from "./controller.ts";
import { InstallFailed } from "./mac-install.ts";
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

function entry(name: string, version = V): ManifestFile {
  const bytes = payload(name);
  return { name, ...classify(name, version)!, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

const namesFor = (version: string) =>
  ["mac-arm64.zip", "mac-x64.zip", "win-x64-setup.exe", "linux-x64.AppImage", "linux-x64.deb"].map(
    (s) => `Character-Prompt-Studio-${version}-${s}`,
  );
const NAMES = namesFor(V);

/** A fake GitHub: releases list, manifest, signature and installers served from memory. */
function fakeGitHub(opts: { version?: string; signWith?: string; prerelease?: boolean } = {}) {
  const version = opts.version ?? V;
  const names = namesFor(version);
  const manifestText = serializeManifest(buildManifest(version, names.map((n) => entry(n, version))));
  const files = new Map<string, Buffer>([
    ["update-manifest.json", Buffer.from(manifestText)],
    ["update-manifest.json.sig", Buffer.from(`${signDetached(Buffer.from(manifestText), opts.signWith ?? key.privateKey)}\n`)],
    ...names.map((n) => [n, payload(n)] as const),
  ]);
  const release = {
    tag_name: `v${version}`,
    draft: false,
    prerelease: opts.prerelease ?? true,
    body: `Notes for ${version}`,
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
    if (cmd === "/bin/rm") rmSync(args[1]!, { recursive: true, force: true });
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

  it("does not offer a release at or above the entitlement's updatesBelow (D29)", async () => {
    const { controller, gh } = setup({ updatesBelow: () => V });
    const state = await controller.check();
    expect(state.status).toMatchObject({ state: "idle" });
    expect(gh.requested.some((url) => url.endsWith(".zip"))).toBe(false);
  });

  describe("when the GitHub API does not answer", () => {
    const PAGE = "https://site.test";
    const limited = async () => new Response("{}", { status: 403 });
    const offline = async () => { throw new Error("net::ERR_INTERNET_DISCONNECTED"); };

    /** The API answers with `api`; the public addresses serve `tags`, of which only V is published. */
    function publicFeed(api: () => Promise<Response>, tags = [`v${V}`]) {
      const gh = fakeGitHub();
      const published = `${RELEASE_DOWNLOAD_BASE}/v${V}/`;
      return vi.fn(async (url: string) => {
        if (url === RELEASES_URL) return api();
        if (url === PUBLIC_FEED_URL) return new Response(tags.map((tag) => `<id>tag:github.com,2008:Repository/1/${tag}</id>`).join(""));
        if (url === LATEST_STABLE_MANIFEST_URL) return gh.fetch("https://dl.test/update-manifest.json");
        return url.startsWith(published) ? gh.fetch(url.replace(published, "https://dl.test/")) : new Response("missing", { status: 404 });
      });
    }

    it.runIf(posix)("still finds, verifies and prepares the update", async () => {
      const { controller } = setup({ fetch: publicFeed(limited) });
      expect((await controller.check()).status).toMatchObject({ state: "ready", version: V });
    });

    it.runIf(posix)("passes over a tag that is not published yet", async () => {
      const { controller } = setup({ fetch: publicFeed(limited, ["v0.3.0", `v${V}`]) });
      expect((await controller.check()).status).toMatchObject({ state: "ready", version: V });
    });

    it.runIf(posix)("uses only the latest stable release when pre-releases are off", async () => {
      const fetch = publicFeed(limited);
      const { controller } = setup({ fetch });
      controller.setAllowPrerelease(false);
      expect((await controller.check()).status).toMatchObject({ state: "ready", version: V });
      expect(fetch).not.toHaveBeenCalledWith(PUBLIC_FEED_URL);
    });

    it("still refuses an untrusted signature, without pointing at a manual download", async () => {
      const { controller } = setup({ fetch: publicFeed(limited), keys: [otherKey.entry], downloadPage: PAGE });
      expect((await controller.check()).status).toMatchObject({ state: "error", message: "Invalid update signature.", downloadUrl: null });
    });

    it("tells a rate limit from a missing connection, and links the download page", async () => {
      const check = async (fetch: UpdaterDeps["fetch"]) => (await setup({ fetch, downloadPage: PAGE }).controller.check()).status;
      expect(await check(limited)).toMatchObject({ state: "error", message: expect.stringContaining("limiting requests"), downloadUrl: PAGE });
      expect(await check(offline)).toMatchObject({ state: "error", message: expect.stringContaining("Could not reach"), downloadUrl: PAGE });
    });
  });

  it.runIf(posix)("says which version failed when the download breaks off", async () => {
    const gh = fakeGitHub();
    const fetch = async (url: string) => {
      if (url.endsWith(".zip")) throw new Error("net::ERR_CONNECTION_RESET");
      return gh.fetch(url);
    };
    const { controller } = setup({ fetch });
    expect((await controller.check()).status).toMatchObject({ state: "error", message: expect.stringContaining(`Version ${V} could not be downloaded`) });
  });

  it.runIf(posix)("macOS: downloads, verifies and stages the zip next to the bundle, then installs on request", async () => {
    const s = setup();
    const seen: string[] = [];
    s.controller.onChange((st) => seen.push(st.status.state));
    const state = await s.controller.check();
    expect(state.status).toEqual({ state: "ready", version: V, notes: `Notes for ${V}` });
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
    expect(state.status).toMatchObject({ state: "error", message: "Invalid update signature." });
    expect(gh.requested.some((u) => u.endsWith(".zip"))).toBe(false);
    expect(await s.controller.install()).toBe(false);

    // Switching locale re-translates active error copy and emits onChange.
    const updates: string[] = [];
    s.controller.onChange((st) => { if (st.status.state === "error") updates.push(st.status.message); });
    s.controller.setLocale("id");
    expect(updates).toEqual(["Tanda tangan pembaruan tidak sah."]);
  });

  it("re-translates unsupported and manual states when setLocale is called", async () => {
    const dev = setup({ packaged: false });
    expect(dev.controller.state().status).toEqual({
      state: "unsupported",
      reason: "Automatic updates are only available in the installed app.",
    });
    dev.controller.setLocale("id");
    expect(dev.controller.state().status).toEqual({
      state: "unsupported",
      reason: "Pembaruan otomatis hanya tersedia di app yang terpasang.",
    });

    const deb = setup({ platform: "linux", arch: "x64", exePath: "/usr/lib/prompt-studio/prompt-studio" });
    await deb.controller.check();
    expect(deb.controller.state().status).toMatchObject({
      state: "manual",
      reason: "The .deb package cannot update itself. Download the new version from the Character Prompt Studio website.",
    });
    deb.controller.setLocale("id");
    expect(deb.controller.state().status).toMatchObject({
      state: "manual",
      reason: "Paket .deb tidak bisa memperbarui dirinya sendiri. Unduh versi baru dari situs Character Prompt Studio.",
    });
  });

  it.runIf(posix)("macOS: falls back to manual when the app folder is not writable", async () => {
    const s = setup({ isWritable: () => false });
    const state = await s.controller.check();
    expect(state.status).toMatchObject({ state: "manual", version: V, downloadUrl: null });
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
      expect(s.controller.state().status).toMatchObject({ state: "error", message: expect.stringContaining("changed") });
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
      expect((await s.controller.check()).status).toMatchObject({ state: "error", message: expect.stringContaining("does not match") });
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
    // fs.rm cannot delete app.asar inside Electron, which these tests do not run in.
    expect(s.run).toHaveBeenCalledWith("/bin/rm", ["-rf", join(s.apps, ".cps-update-old")]);
    expect(existsSync(join(s.apps, ".cps-update-fresh"))).toBe(true);
    expect(existsSync(join(s.apps, ".cps-update-keep"))).toBe(true);
  });

  it("on start, records a successful install", async () => {
    const afterInstalled = vi.fn(async () => undefined);
    const s = setup({ current: V, afterInstalled });
    saveSettings(s.dataDir, pendingV);
    await started(s);
    expect(loadSettings(s.dataDir)).toMatchObject({ pending: null, failedVersions: [] });
    expect(readFileSync(join(s.dataDir, "updater.json"), "utf8")).toContain('"pending": null');
    expect(afterInstalled).toHaveBeenCalledWith(V);
  });

  it("on start, retries recording the installed version if the marker could not be persisted", async () => {
    const afterInstalled = vi.fn<NonNullable<UpdaterDeps["afterInstalled"]>>()
      .mockRejectedValueOnce(new Error("marker unavailable"))
      .mockResolvedValueOnce(undefined);
    const s = setup({ current: V, afterInstalled });
    saveSettings(s.dataDir, pendingV);
    await started(s);
    expect(loadSettings(s.dataDir).pending).toEqual(pendingV.pending);
    await started(s);
    expect(loadSettings(s.dataDir).pending).toBeNull();
    expect(afterInstalled).toHaveBeenCalledTimes(2);
  });

  it("on start, leaves the desktop update record alone in development", async () => {
    const afterInstalled = vi.fn(async () => undefined);
    const s = setup({ current: V, afterInstalled, packaged: false });
    saveSettings(s.dataDir, pendingV);
    await started(s);
    expect(loadSettings(s.dataDir).pending).toEqual(pendingV.pending);
    expect(afterInstalled).not.toHaveBeenCalled();
  });

  it("on start, does not report an install that was cancelled or rolled back as completed", async () => {
    const afterInstalled = vi.fn(async () => undefined);
    const s = setup({ current: "0.1.0", afterInstalled });
    saveSettings(s.dataDir, pendingV);
    await started(s);
    expect(afterInstalled).not.toHaveBeenCalled();
  });

  describe("Stage 4 approval & handover safeguards", () => {
    function nativeServing(bytes: Buffer, dir: string, fileName = "setup.exe") {
      return {
        download: vi.fn<NativeUpdater["download"]>(async (_v, _feed, progress) => {
          progress(50);
          const file = join(dir, fileName);
          writeFileSync(file, bytes);
          return file;
        }),
        install: vi.fn<() => void>(),
      };
    }

    it.runIf(posix)("macOS: install(expectedVersion) succeeds when matching and preserves GUI install()", async () => {
      const s = setup();
      await s.controller.check();
      expect(await s.controller.install(V)).toBe(true);
      expect(s.launch).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: V }));
      expect(s.quit).toHaveBeenCalledTimes(1);
      // Single flight still blocks a subsequent call without or with version.
      expect(await s.controller.install()).toBe(false);
      expect(await s.controller.install(V)).toBe(false);
    });

    it.runIf(posix)("refuses mismatched or empty expectedVersion without disturbing the ready update for GUI install()", async () => {
      const beforeInstall = vi.fn(async () => undefined);
      const s = setup({ beforeInstall });
      expect(await s.controller.install(V)).toBe(false);

      await s.controller.check();
      expect(await s.controller.install("0.3.0")).toBe(false);
      expect(await s.controller.install("")).toBe(false);
      expect(beforeInstall).not.toHaveBeenCalled();
      expect(s.launch).not.toHaveBeenCalled();
      expect(s.quit).not.toHaveBeenCalled();
      expect(loadSettings(s.dataDir).pending).toBeNull();
      expect(s.controller.state().status).toEqual({ state: "ready", version: V, notes: `Notes for ${V}` });

      // GUI no-arg install() remains fully compatible.
      expect(await s.controller.install()).toBe(true);
      expect(s.launch).toHaveBeenCalledTimes(1);
      expect(s.quit).toHaveBeenCalledTimes(1);
    });

    it("never installs an older approved version after a newer release becomes ready", async () => {
      const dir = mkdtempSync(join(tmpdir(), "native-change-"));
      dirs.push(dir);
      const vNext = "0.3.0";
      const exeNext = `Character-Prompt-Studio-${vNext}-win-x64-setup.exe`;
      const gh = fakeGitHub({ version: vNext, prerelease: false });
      const native = nativeServing(payload(exeNext), dir);
      const s = setup({
        platform: "win32",
        arch: "x64",
        exePath: "C:\\x\\app.exe",
        fetch: gh.fetch,
        native: async () => native,
      });
      await s.controller.check();
      expect(s.controller.state().status).toMatchObject({ state: "ready", version: vNext });

      expect(await s.controller.install(V)).toBe(false);
      expect(native.install).not.toHaveBeenCalled();
      expect(await s.controller.install(vNext)).toBe(true);
      expect(native.install).toHaveBeenCalledTimes(1);
    });

    it.runIf(posix)("invalidates a prepared prerelease when setAllowPrerelease(false) is called", async () => {
      const s = setup();
      await s.controller.check();
      expect(s.controller.state().status).toMatchObject({ state: "ready", version: V });

      const next = s.controller.setAllowPrerelease(false);
      expect(next.allowPrerelease).toBe(false);
      expect(next.status).toMatchObject({ state: "idle" });
      expect(await s.controller.install(V)).toBe(false);
      expect(await s.controller.install()).toBe(false);
      expect(s.launch).not.toHaveBeenCalled();
      expect(s.quit).not.toHaveBeenCalled();
    });

    it("keeps a prepared stable release ready when setAllowPrerelease(false) is called", async () => {
      const dir = mkdtempSync(join(tmpdir(), "native-stable-"));
      dirs.push(dir);
      const exe = `Character-Prompt-Studio-${V}-win-x64-setup.exe`;
      const gh = fakeGitHub({ prerelease: false });
      const native = nativeServing(payload(exe), dir);
      const s = setup({
        platform: "win32",
        arch: "x64",
        exePath: "C:\\x\\app.exe",
        fetch: gh.fetch,
        native: async () => native,
      });
      await s.controller.check();
      const next = s.controller.setAllowPrerelease(false);
      expect(next.status).toMatchObject({ state: "ready", version: V });
      expect(await s.controller.install(V)).toBe(true);
      expect(native.install).toHaveBeenCalledTimes(1);
    });

    it.runIf(posix)("aborts install when setAllowPrerelease(false) runs during beforeInstall()", async () => {
      const resume = vi.fn(async () => undefined);
      let ctrl: UpdaterController;
      const beforeInstall = vi.fn(async () => {
        ctrl.setAllowPrerelease(false);
        return resume;
      });
      const s = setup({ beforeInstall });
      ctrl = s.controller;
      await s.controller.check();

      expect(await s.controller.install(V)).toBe(false);
      expect(resume).toHaveBeenCalledTimes(1);
      expect(s.launch).not.toHaveBeenCalled();
      expect(s.quit).not.toHaveBeenCalled();
      expect(loadSettings(s.dataDir).pending).toBeNull();
      expect(s.controller.state().status).toMatchObject({ state: "error" });
    });

    it.runIf(posix)("does not become ready if setAllowPrerelease(false) is called while downloading", async () => {
      let ctrl: UpdaterController;
      const gh = fakeGitHub({ prerelease: true });
      const slowFetch: typeof gh.fetch = vi.fn(async (url: string) => {
        const res = await gh.fetch(url);
        if (url.endsWith(".zip")) ctrl.setAllowPrerelease(false);
        return res;
      });
      const s = setup({ fetch: slowFetch });
      ctrl = s.controller;

      const state = await s.controller.check();
      expect(state.status).toMatchObject({ state: "idle" });
      expect(readdirSync(s.apps).filter((n) => n.startsWith(".cps-update-"))).toEqual([]);
      expect(await s.controller.install(V)).toBe(false);
    });

    it("revalidates native installer immediately before handing over (tampered during beforeInstall)", async () => {
      const dir = mkdtempSync(join(tmpdir(), "native-before-"));
      dirs.push(dir);
      const exe = `Character-Prompt-Studio-${V}-win-x64-setup.exe`;
      const native = nativeServing(payload(exe), dir);
      const resume = vi.fn(async () => undefined);
      const beforeInstall = vi.fn(async () => {
        writeFileSync(join(dir, "setup.exe"), Buffer.from("tampered during beforeInstall"));
        return resume;
      });
      const s = setup({
        platform: "win32",
        arch: "x64",
        exePath: "C:\\x\\app.exe",
        native: async () => native,
        beforeInstall,
      });
      await s.controller.check();

      expect(await s.controller.install(V)).toBe(false);
      expect(resume).toHaveBeenCalledTimes(1);
      expect(native.install).not.toHaveBeenCalled();
      expect(loadSettings(s.dataDir).pending).toBeNull();
      expect(s.controller.state().status).toMatchObject({ state: "error", message: expect.stringContaining("changed") });
    });

    it("revalidates AppImage folder writability immediately before handing over", async () => {
      const dir = mkdtempSync(join(tmpdir(), "appimage-before-"));
      dirs.push(dir);
      const appImage = `Character-Prompt-Studio-${V}-linux-x64.AppImage`;
      const native = nativeServing(payload(appImage), dir, "app.AppImage");
      let writable = true;
      const resume = vi.fn(async () => undefined);
      const beforeInstall = vi.fn(async () => {
        writable = false;
        return resume;
      });
      const s = setup({
        platform: "linux",
        arch: "x64",
        exePath: "/tmp/.mount_x/prompt-studio",
        env: { APPIMAGE: "/opt/apps/Character-Prompt-Studio.AppImage" },
        isWritable: () => writable,
        native: async () => native,
        beforeInstall,
      });
      await s.controller.check();

      expect(await s.controller.install(V)).toBe(false);
      expect(resume).toHaveBeenCalledTimes(1);
      expect(native.install).not.toHaveBeenCalled();
      expect(loadSettings(s.dataDir).pending).toBeNull();
    });

    it.runIf(posix)("macOS: revalidates staged bundle signature & version immediately before handing over", async () => {
      let rejectCodesign = false;
      const resume = vi.fn(async () => undefined);
      const beforeInstall = vi.fn(async () => {
        rejectCodesign = true;
        return resume;
      });
      const base = setup();
      const s = setup({
        beforeInstall,
        run: vi.fn(async (cmd: string, args: string[]) => {
          if (cmd.endsWith("codesign") && rejectCodesign) throw new Error("invalid signature");
          return base.run(cmd, args);
        }),
      });
      await s.controller.check();

      expect(await s.controller.install(V)).toBe(false);
      expect(resume).toHaveBeenCalledTimes(1);
      expect(s.launch).not.toHaveBeenCalled();
      expect(s.quit).not.toHaveBeenCalled();
      expect(loadSettings(s.dataDir).pending).toBeNull();
      expect(s.controller.state().status).toMatchObject({ state: "error", message: expect.stringContaining("code signature") });
    });

    it.runIf(posix)("resumes the backend if the MCP request is cancelled during the drain", async () => {
      const cancel = new AbortController();
      const resume = vi.fn(async () => undefined);
      const launch = vi.fn(async () => undefined);
      const s = setup({
        launch,
        beforeInstall: async () => {
          cancel.abort();
          return resume;
        },
      });
      const ready = await s.controller.check();
      expect(ready.status.state).toBe("ready");
      if (ready.status.state !== "ready") throw new Error("Expected a prepared update.");
      expect(await s.controller.install(ready.status.version, cancel.signal)).toBe(false);
      expect(launch).not.toHaveBeenCalled();
      expect(resume).toHaveBeenCalledOnce();
    });

    it.runIf(posix)("protects active backend jobs via beforeInstall and allows re-checking afterward", async () => {
      let activeJobs = true;
      const beforeInstall = vi.fn(async () => {
        if (activeJobs) throw new InstallFailed("Masih ada pekerjaan yang berjalan. Selesaikan pekerjaan sebelum memasang pembaruan.");
        return undefined;
      });
      const s = setup({ beforeInstall });
      await s.controller.check();

      expect(await s.controller.install(V)).toBe(false);
      expect(s.launch).not.toHaveBeenCalled();
      expect(s.quit).not.toHaveBeenCalled();
      expect(loadSettings(s.dataDir).pending).toBeNull();
      expect(s.controller.state().status).toMatchObject({
        state: "error",
        message: expect.stringContaining("pekerjaan yang berjalan"),
      });

      activeJobs = false;
      expect((await s.controller.check()).status).toMatchObject({ state: "ready", version: V });
      expect(await s.controller.install(V)).toBe(true);
      expect(s.launch).toHaveBeenCalledTimes(1);
      expect(s.quit).toHaveBeenCalledTimes(1);
    });
  });
});
