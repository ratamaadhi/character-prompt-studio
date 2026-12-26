#!/usr/bin/env node
// Packaged desktop smoke test over Chrome DevTools Protocol (Node 24 global WebSocket).
// Usage:
//   node scripts/smoke-desktop.mjs --exe <path> [--arg <flag>]... [--resources-dir <dir>]
//     [--fake-bin <dir>] [--screenshot <path>] [--timeout <ms>]
import { spawn, spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { seedEntitlement } from "./smoke-entitlement.mjs";

// 2-second 64x64 1fps MPEG-4 testsrc clip (3,485 bytes). Kept inline so the smoke test does not
// depend on system ffmpeg or encoders omitted from the minimal LGPL bundled ffmpeg.
const TEST_CLIP_MP4_BASE64 =
  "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";

const EXPECTED_FAKE_VERSIONS = [
  "fake-claude 9.9.9",
  "fake-codex 9.9.9",
  "fake-opencode 9.9.9",
  "fake-agy 9.9.9",
];

function parseArgs(argv) {
  const opts = {
    exe: "",
    extraArgs: [],
    resourcesDir: "",
    fakeBin: "",
    screenshot: "smoke-screenshot.png",
    timeoutMs: 60_000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--exe") opts.exe = argv[++i] ?? "";
    else if (a === "--arg") opts.extraArgs.push(argv[++i] ?? "");
    else if (a === "--resources-dir") opts.resourcesDir = argv[++i] ?? "";
    else if (a === "--fake-bin") opts.fakeBin = argv[++i] ?? "";
    else if (a === "--screenshot") opts.screenshot = argv[++i] ?? "";
    else if (a === "--timeout") opts.timeoutMs = Number(argv[++i]);
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!opts.exe) throw new Error("--exe is required");
  if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) throw new Error("--timeout must be a positive number");
  return opts;
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

function createSolidPng(width, height, r, g, b, a = 255) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = row + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function normalizePath(p) {
  let canonical = p;
  try {
    canonical = realpathSync.native(p);
  } catch {
    canonical = resolve(p);
  }
  const forward = canonical.replaceAll("\\", "/");
  return process.platform === "win32" ? forward.toLowerCase() : forward;
}

function isSystemPath(p) {
  const n = normalizePath(p);
  return (
    n.startsWith("/usr/") ||
    n.startsWith("/bin/") ||
    n.startsWith("/sbin/") ||
    n.startsWith("/opt/homebrew/") ||
    n.startsWith("/usr/local/") ||
    /^[a-z]:\/windows\//.test(n) ||
    /^[a-z]:\/programdata\/chocolatey\//.test(n)
  );
}

class CdpClient {
  #ws;
  #nextId = 1;
  #pending = new Map();
  #listeners = new Map();

  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.#pending.get(msg.id);
        if (!entry) return;
        this.#pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(`CDP ${entry.method} failed: ${msg.error.message}`));
        else entry.resolve(msg.result);
        return;
      }
      if (msg.method) {
        const set = this.#listeners.get(msg.method);
        if (set) {
          for (const fn of set) fn(msg.params ?? {});
        }
      }
    });
    ws.addEventListener("close", () => {
      for (const [id, entry] of this.#pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`CDP WebSocket closed while waiting for ${entry.method}`));
        this.#pending.delete(id);
      }
    });
  }

  static async connect(wsUrl, timeoutMs = 10_000) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolveConn, rejectConn) => {
      const timer = setTimeout(() => {
        ws.close();
        rejectConn(new Error(`Timed out connecting to CDP WebSocket ${wsUrl}`));
      }, timeoutMs);
      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolveConn();
      }, { once: true });
      ws.addEventListener("error", (err) => {
        clearTimeout(timer);
        rejectConn(new Error(`CDP WebSocket connection error: ${err?.message ?? "unknown"}`));
      }, { once: true });
    });
    return new CdpClient(ws);
  }

  send(method, params = {}, timeoutMs = 15_000) {
    const id = this.#nextId++;
    return new Promise((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        rejectCall(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.#pending.set(id, { method, resolve: resolveCall, reject: rejectCall, timer });
      this.#ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalExpr(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "JS exception";
      throw new Error(`Page evaluation failed: ${text}`);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.#ws.close();
    } catch {}
  }
}

async function waitForDevToolsTarget(port, childState, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const endpoint = `http://127.0.0.1:${port}/json/list`;
  let lastError = "no targets";
  while (Date.now() < deadline) {
    if (childState.exited) {
      throw new Error(
        `App exited before DevTools endpoint was ready (code=${childState.code}, signal=${childState.signal}).\n${childState.logs()}`,
      );
    }
    try {
      const res = await fetch(endpoint);
      if (res.ok) {
        const targets = await res.json();
        const page =
          targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl && String(t.url).startsWith("app://")) ||
          targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page;
        lastError = `targets=${JSON.stringify(targets.map((t) => ({ type: t.type, url: t.url })))}`;
      } else {
        lastError = `HTTP ${res.status}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for DevTools at ${endpoint} (${lastError}).\n${childState.logs()}`);
}

async function waitForCondition(description, fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastDetail = "";
  while (Date.now() < deadline) {
    const outcome = await fn();
    if (outcome?.ok) return outcome.value;
    if (outcome?.detail !== undefined) lastDetail = String(outcome.detail);
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${description} (timed out after ${timeoutMs}ms${lastDetail ? `; last state: ${lastDetail}` : ""})`);
}

async function navigateAndReady(cdp, url, expectedPath, timeoutMs) {
  await cdp.send("Page.navigate", { url });
  await waitForCondition(
    `Waiting for ${url} to load`,
    async () => {
      const state = await cdp.evalExpr(`({
        href: location.href,
        pathname: location.pathname,
        readyState: document.readyState,
        title: document.title,
      })`);
      const ok =
        state &&
        state.pathname === expectedPath &&
        state.readyState === "complete" &&
        typeof state.title === "string" &&
        state.title.endsWith("Character Prompt Studio");
      return { ok, value: state, detail: JSON.stringify(state) };
    },
    timeoutMs,
  );
}

async function setInputFile(cdp, selector, filePath) {
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  if (!nodeId) throw new Error(`File input not found for selector: ${selector}`);
  await cdp.send("DOM.setFileInputFiles", { nodeId, files: [filePath] });
}

async function saveScreenshot(cdp, screenshotPath) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" }, 8_000);
  await mkdir(dirname(resolve(screenshotPath)), { recursive: true });
  await writeFile(screenshotPath, Buffer.from(data, "base64"));
}

async function killChildTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    try {
      child.kill("SIGTERM");
    } catch {}
    await new Promise((r) => setTimeout(r, 1500));
    if (child.exitCode === null && child.signalCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {}
    }
  }
}

/** The app and backend logs say why a page failed; the data folder is deleted right after. */
async function printLogs(dir) {
  for (const name of await readdir(dir).catch(() => [])) {
    const lines = (await readFile(join(dir, name), "utf8")).trim().split("\n");
    console.error(`--- ${name} ---\n${lines.slice(-40).join("\n")}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const port = await getFreePort();
  const tempRoot = await mkdtemp(join(tmpdir(), "prompt-studio-smoke-"));
  const dataDir = join(tempRoot, "data");
  const mediaDir = join(tempRoot, "media");
  await mkdir(dataDir, { recursive: true });
  await mkdir(mediaDir, { recursive: true });
  await seedEntitlement(dataDir);

  const env = { ...process.env, PROMPT_STUDIO_DATA_DIR: dataDir };
  delete env.ELECTRON_RUN_AS_NODE;

  const launchArgs = [...opts.extraArgs, `--remote-debugging-port=${port}`];
  console.log(`Launching: ${opts.exe} ${launchArgs.join(" ")}`);
  const child = spawn(opts.exe, launchArgs, {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let stdout = "";
  let stderr = "";
  const append = (buf, chunk) => (buf + chunk).slice(-16_384);
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (c) => { stdout = append(stdout, c); });
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (c) => { stderr = append(stderr, c); });

  const childState = {
    exited: false,
    code: null,
    signal: null,
    logs: () => `--- stdout ---\n${stdout.trim()}\n--- stderr ---\n${stderr.trim()}`,
  };
  child.on("exit", (code, signal) => {
    childState.exited = true;
    childState.code = code;
    childState.signal = signal;
  });

  let cdp = null;
  let screenshotSaved = false;

  try {
    const target = await waitForDevToolsTarget(port, childState, opts.timeoutMs);
    console.log(`Connected target: ${target.url}`);
    cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");

    // 1. Settings page: verify title, 4 fake CLI versions + paths, and bundled ffmpeg/ffprobe.
    console.log("Checking app://local/settings ...");
    await navigateAndReady(cdp, "app://local/settings", "/settings", opts.timeoutMs);

    const settingsState = await waitForCondition(
      "Waiting for runners and ffmpeg status on /settings",
      async () => {
        const snap = await cdp.evalExpr(`(() => {
          const text = document.body?.innerText ?? "";
          const runnersSection = document.querySelector('[aria-labelledby="runners-heading"]');
          const systemSection = document.querySelector('[aria-labelledby="system-heading"]');
          const runnerPaths = Array.from(runnersSection?.querySelectorAll("p") ?? [])
            .map((el) => el.textContent?.trim() ?? "")
            .filter((t) => t.startsWith("Detected path:"))
            .map((t) => t.replace(/^Detected path:\\s*/, ""));
          const ddPaths = {};
          for (const dt of systemSection?.querySelectorAll("dt") ?? []) {
            const name = dt.textContent?.split("·")[0]?.trim();
            const dd = dt.parentElement?.querySelector("dd")?.textContent?.trim();
            if (name && dd) ddPaths[name] = dd;
          }
          return {
            title: document.title,
            runnersText: runnersSection?.innerText ?? "",
            systemText: systemSection?.innerText ?? "",
            runnerPaths,
            ddPaths,
            bodyReady: !text.includes("Detecting local runners") && !text.includes("Checking ffmpeg and ffprobe availability"),
          };
        })()`);

        if (!snap || !snap.bodyReady) {
          return { ok: false, detail: "still loading settings sections" };
        }
        const missingVersions = EXPECTED_FAKE_VERSIONS.filter((v) => !snap.runnersText.includes(v));
        const hasFfmpeg = snap.systemText.includes("Available") && !snap.systemText.includes("Unavailable");
        if (missingVersions.length > 0 || !hasFfmpeg || !snap.ddPaths.ffmpeg || !snap.ddPaths.ffprobe) {
          return {
            ok: false,
            detail: JSON.stringify({
              missingVersions,
              hasFfmpeg,
              runnerPaths: snap.runnerPaths,
              ddPaths: snap.ddPaths,
            }),
          };
        }
        return { ok: true, value: snap };
      },
      opts.timeoutMs,
    );

    if (!settingsState.title.endsWith("Character Prompt Studio")) {
      throw new Error(`Unexpected /settings title: "${settingsState.title}"`);
    }

    if (opts.fakeBin) {
      const expectedFakePrefix = normalizePath(resolve(opts.fakeBin));
      if (settingsState.runnerPaths.length < 4) {
        throw new Error(`Expected 4 detected runner paths, got: ${JSON.stringify(settingsState.runnerPaths)}`);
      }
      for (const p of settingsState.runnerPaths) {
        const norm = normalizePath(p);
        if (!norm.startsWith(expectedFakePrefix + "/") && norm !== expectedFakePrefix) {
          throw new Error(`Runner path "${p}" did not come from fake bin dir "${opts.fakeBin}"`);
        }
      }
    }

    for (const tool of ["ffmpeg", "ffprobe"]) {
      const resolvedPath = settingsState.ddPaths[tool];
      if (!resolvedPath) throw new Error(`Missing ${tool} path in Settings system section`);
      const norm = normalizePath(resolvedPath);
      if (isSystemPath(norm)) {
        throw new Error(`${tool} resolved to a system path instead of bundled resources: "${resolvedPath}"`);
      }
      if (opts.resourcesDir) {
        const expectedPrefix = normalizePath(join(resolve(opts.resourcesDir), "ffmpeg"));
        if (!norm.startsWith(expectedPrefix + "/")) {
          throw new Error(`${tool} path "${resolvedPath}" is not inside expected resources dir "${expectedPrefix}"`);
        }
      } else if (!/\/resources\/ffmpeg\/ff(mpeg|probe)(\.exe)?$/i.test(norm)) {
        throw new Error(`${tool} path "${resolvedPath}" does not look like a bundled resources/ffmpeg binary`);
      }
    }
    console.log("Settings checks passed:", {
      versions: EXPECTED_FAKE_VERSIONS,
      ffmpegPath: settingsState.ddPaths.ffmpeg,
      ffprobePath: settingsState.ddPaths.ffprobe,
    });

    // 2. Motion page: verify ffmpeg available, upload PNG (sharp) + 2s MP4 (ffprobe) via DOM.setFileInputFiles.
    console.log("Checking app://local/motion ...");
    await navigateAndReady(cdp, "app://local/motion", "/motion", opts.timeoutMs);

    await waitForCondition(
      "Waiting for Motion page ffmpeg availability check",
      async () => {
        const state = await cdp.evalExpr(`(() => {
          const text = document.body?.innerText ?? "";
          return {
            checking: text.includes("Checking ffmpeg"),
            missing: text.includes("ffmpeg is unavailable"),
            error: text.includes("Could not check ffmpeg"),
            hasPhotoInput: Boolean(document.querySelector('input[type="file"][accept*="image/png"]')),
            hasVideoInput: Boolean(document.querySelector('input[type="file"][accept^="video/"]')),
          };
        })()`);
        if (state?.missing || state?.error) {
          throw new Error(`Motion page reported ffmpeg unavailable/error: ${JSON.stringify(state)}`);
        }
        return {
          ok: Boolean(state && !state.checking && state.hasPhotoInput && state.hasVideoInput),
          detail: JSON.stringify(state),
        };
      },
      opts.timeoutMs,
    );

    const photoPath = join(mediaDir, "smoke-photo.png");
    const videoPath = join(mediaDir, "smoke-clip.mp4");
    await writeFile(photoPath, createSolidPng(64, 64, 48, 128, 220));
    await writeFile(videoPath, Buffer.from(TEST_CLIP_MP4_BASE64, "base64"));

    console.log("Uploading test photo (exercises sharp + uploadMedia + SQLite) ...");
    await setInputFile(cdp, 'input[type="file"][accept*="image/png"]', photoPath);
    await waitForCondition(
      "Waiting for uploaded photo preview on /motion",
      async () => {
        const state = await cdp.evalExpr(`(() => {
          const alert = document.querySelector('[role="alert"]')?.textContent?.trim();
          const img = document.querySelector('[data-media-tile] img');
          return {
            alert,
            src: img?.getAttribute("src") ?? null,
            complete: img?.complete ?? false,
            naturalWidth: img?.naturalWidth ?? 0,
          };
        })()`);
        if (state?.alert) throw new Error(`Photo upload rejected: ${state.alert}`);
        return {
          ok: Boolean(state?.src?.includes("/api/media/") && state.complete && state.naturalWidth > 0),
          detail: JSON.stringify(state),
        };
      },
      opts.timeoutMs,
    );

    console.log("Uploading 2s test video (exercises bundled ffprobe + uploadMedia + SQLite) ...");
    await setInputFile(cdp, 'input[type="file"][accept^="video/"]', videoPath);
    const videoState = await waitForCondition(
      "Waiting for video duration label on /motion",
      async () => {
        const state = await cdp.evalExpr(`(() => {
          const alert = document.querySelector('[role="alert"]')?.textContent?.trim();
          // The video tile is the one with a duration label ("2s"). No regex here: this code is a
          // template literal, where "\\b" would turn into a backspace. Its thumbnail is a poster <img>
          // (?thumb=), made by the bundled ffmpeg; a <video> there means the poster failed.
          const tile = [...document.querySelectorAll('[data-media-tile]')].find((t) => (t.textContent ?? "").includes("2s"));
          const img = tile?.querySelector('img');
          return {
            alert,
            src: img?.getAttribute("src") ?? null,
            complete: img?.complete ?? false,
            naturalWidth: img?.naturalWidth ?? 0,
            fellBackToVideo: Boolean(tile?.querySelector('video')),
            tileText: tile?.textContent ?? "",
          };
        })()`);
        if (state?.alert) throw new Error(`Video upload rejected: ${state.alert}`);
        if (state?.fellBackToVideo) throw new Error(`Video poster thumbnail failed to load: ${JSON.stringify(state)}`);
        // No trailing \b: the tile's "Replace from gallery" button text follows the label directly ("2sReplace…").
        const hasDuration = /\b2s/.test(state?.tileText ?? "");
        return {
          ok: Boolean(state?.src?.includes("/api/media/") && state.src.includes("thumb=") && state.complete && state.naturalWidth > 0 && hasDuration),
          value: state,
          detail: JSON.stringify(state),
        };
      },
      opts.timeoutMs,
    );
    console.log("Motion upload checks passed:", videoState);

    await saveScreenshot(cdp, opts.screenshot);
    screenshotSaved = true;
    console.log(`Saved screenshot to ${opts.screenshot}`);
  } finally {
    if (!screenshotSaved && cdp) {
      try {
        await saveScreenshot(cdp, opts.screenshot);
        console.log(`Saved failure screenshot to ${opts.screenshot}`);
      } catch (err) {
        console.warn("Could not capture failure screenshot:", err instanceof Error ? err.message : err);
      }
    }
    if (cdp) {
      try {
        await cdp.send("Browser.close", {}, 3_000);
      } catch {}
      cdp.close();
    }
    await killChildTree(child);
    if (!screenshotSaved) await printLogs(join(dataDir, "logs"));
    await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});
