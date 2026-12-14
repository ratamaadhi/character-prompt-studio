// The window loads app:// assets here and sends dynamic requests to the local backend.
// In dev, ELECTRON_DEV_URL points the window at `vite dev`.
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, screen, shell } from "electron";
import { buildContextMenuTemplate } from "./context-menu.ts";
import { isSameApp, mediaFileName, mediaIdFromUrl } from "./open-media.ts";
import { accessSync, constants as fsConstants, existsSync, readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { IPC, type DesktopInfo } from "./ipc.ts";
import { createRotatingLog, describeError, type RotatingLog } from "./log.ts";
import { buildMenuTemplate } from "./menu.ts";
import { loadLoginShellPath } from "./shell-path.ts";
import { loadWindowState, resolveWindowBounds, saveWindowState, MIN_SIZE, type WindowState } from "./window-state.ts";
import { UpdaterController } from "./updater/controller.ts";
import { InstallFailed } from "./updater/mac-install.ts";
import { createNativeUpdater } from "./updater/native.ts";
import { BackendClient } from "./backend-client.ts";
import { staticFile } from "./app-file.ts";

const SCHEME = "app";
const ORIGIN = `${SCHEME}://local`;
const devUrl = process.env.ELECTRON_DEV_URL;
const confirmationRequest = process.argv.find(arg => arg.startsWith("--prompt-studio-confirmation="))?.slice("--prompt-studio-confirmation=".length);
const mediaRequest = process.argv.find(arg => arg.startsWith("--prompt-studio-media="))?.slice("--prompt-studio-media=".length);
let backend: BackendClient | undefined;

app.setName("Character Prompt Studio");

// Same resolution as src/server/store.server.ts.
const dataDir = process.env.PROMPT_STUDIO_DATA_DIR || join(homedir(), ".prompt-studio");
const logDir = join(dataDir, "logs");
const windowStateFile = join(dataDir, "window-state.json");
// Log lines are redacted (keys, tokens) and the home folder is shortened; see log.ts and D10.
const log: RotatingLog = createRotatingLog({ dir: logDir, home: homedir() });

process.on("uncaughtException", (err) => {
  log.error(`uncaughtException: ${describeError(err)}`);
  if (app.isReady()) {
    dialog.showErrorBox("Terjadi kesalahan tak terduga", "Detailnya dicatat di log. Buka Bantuan → Buka Folder Log untuk melampirkannya pada laporan bug.");
  }
});
process.on("unhandledRejection", (reason) => log.error(`unhandledRejection: ${describeError(reason)}`));

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  },
]);

if (confirmationRequest || mediaRequest) {
  const task = confirmationRequest
    ? import("./confirmation-helper.ts").then(helper => helper.runConfirmationHelper(confirmationRequest))
    : import("./media-helper.ts").then(helper => helper.runMediaHelper(mediaRequest!));
  void task.then(() => app.exit(0)).catch(error => {
    console.error(describeError(error));
    app.exit(1);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  if (process.platform === "win32") app.setAppUserModelId("dev.tama.characterpromptstudio");
  app.whenReady().then(start).catch((err) => {
    console.error(err);
    app.exit(1);
  });
}

async function start() {
  const pathSource = loadLoginShellPath();
  configureBundledFfmpeg();
  await logStartup(pathSource);
  registerIpc();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      buildMenuTemplate({
        platform: process.platform,
        appName: app.getName(),
        packaged: app.isPackaged,
        actions: { openAbout, openLogFolder: () => void openLogFolder() },
      }),
    ),
  );
  if (!devUrl) await registerAppProtocol();
  createWindow();
  void updater.start().catch((err) => log.error(`updater start: ${describeError(err)}`));
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

function configureBundledFfmpeg() {
  if (!app.isPackaged) return;
  const dir = join(process.resourcesPath, "ffmpeg");
  if (existsSync(dir)) process.env.PROMPT_STUDIO_FFMPEG_DIR = dir;
}

const CLI_COMMANDS = ["claude", "codex", "opencode", "agy"] as const;

/** First match for `command` on PATH (with PATHEXT on Windows), or undefined. */
function findOnPath(command: string): string | undefined {
  const exts = process.platform === "win32" ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, command + ext);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

async function logStartup(pathSource: string) {
  const ffmpegDir = process.env.PROMPT_STUDIO_FFMPEG_DIR;
  const clis = CLI_COMMANDS.map((c) => `${c}=${findOnPath(c) ? "found" : "missing"}`).join(" ");
  log.info(
    [
      `start ${app.getName()} ${app.getVersion()} (${app.isPackaged ? "packaged" : "dev"})`,
      `electron ${process.versions.electron} chromium ${process.versions.chrome} node ${process.versions.node}`,
      `${process.platform}-${process.arch} ${process.getSystemVersion()}`,
      `PATH source: ${pathSource}, ${(process.env.PATH ?? "").split(delimiter).filter(Boolean).length} entries`,
      `ffmpeg dir: ${ffmpegDir ?? "none (PATH)"}`,
      `CLIs: ${clis}`,
      `data dir: ${dataDir}`,
    ].join(" | "),
  );
}

function desktopInfo(): DesktopInfo {
  return {
    electron: process.versions.electron ?? "",
    chromium: process.versions.chrome ?? "",
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    dataDir,
    logDir,
    ffmpegDir: process.env.PROMPT_STUDIO_FFMPEG_DIR ?? null,
  };
}

async function openLogFolder(): Promise<boolean> {
  // The folder may not exist yet if nothing was logged; the startup line normally creates it.
  const error = await shell.openPath(logDir);
  if (error) log.warn(`openPath failed: ${error}`);
  return !error;
}

function openAbout() {
  const win = BrowserWindow.getAllWindows()[0] ?? createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.webContents.send(IPC.navigate, "/about");
}

const execFileAsync = promisify(execFile);

// In-app updater (D18). Inert in dev (not packaged); see desktop/updater/controller.ts.
const updater = new UpdaterController({
  current: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  exePath: app.getPath("exe"),
  env: { APPIMAGE: process.env.APPIMAGE },
  dataDir,
  pid: process.pid,
  packaged: app.isPackaged,
  fetch: (url) =>
    net.fetch(url, url.startsWith("https://api.github.com/") ? { headers: { Accept: "application/vnd.github+json" } } : undefined),
  run: async (cmd, args) => ({ stdout: (await execFileAsync(cmd, args)).stdout }),
  isWritable: (dir) => {
    try {
      accessSync(dir, fsConstants.W_OK);
      return true;
    } catch {
      return false;
    }
  },
  log,
  native: () => createNativeUpdater(log),
  async beforeInstall() {
    try { return await backend?.pauseForUpdate(); }
    catch (error) {
      throw new InstallFailed(error instanceof Error ? error.message : "Backend Prompt Studio belum siap diperbarui.");
    }
  },
  quit: () => app.quit(),
});
updater.onChange((state) => {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.updateChanged, state);
});

function registerIpc() {
  // Only this app's own pages may call the bridge.
  const trusted = (event: Electron.IpcMainInvokeEvent) => {
    try {
      return new URL(event.senderFrame?.url ?? "").origin === new URL(devUrl ?? `${ORIGIN}/`).origin;
    } catch {
      return false;
    }
  };
  ipcMain.handle(IPC.info, (event) => (trusted(event) ? desktopInfo() : null));
  ipcMain.handle(IPC.openLogFolder, (event) => (trusted(event) ? openLogFolder() : false));
  ipcMain.handle(IPC.updateState, (event) => (trusted(event) ? updater.state() : null));
  ipcMain.handle(IPC.updateCheck, (event) => (trusted(event) ? updater.check() : null));
  ipcMain.handle(IPC.updateInstall, (event) => (trusted(event) ? updater.install() : false));
  ipcMain.handle(IPC.updateSetPrerelease, (event, value: unknown) =>
    trusted(event) && typeof value === "boolean" ? updater.setAllowPrerelease(value) : null,
  );
  ipcMain.handle(IPC.ffmpegLicense, (event) => {
    const dir = process.env.PROMPT_STUDIO_FFMPEG_DIR;
    if (!trusted(event) || !dir) return null;
    try {
      return readFileSync(join(dir, "LICENSE.txt"), "utf8");
    } catch {
      return null;
    }
  });
}

app.on("render-process-gone", (_event, _contents, details) => log.error(`render-process-gone: ${details.reason} (exit ${details.exitCode})`));
app.on("child-process-gone", (_event, details) => log.error(`child-process-gone: ${details.type} ${details.reason} (exit ${details.exitCode})`));

app.on("window-all-closed", () => {
  if (!confirmationRequest && !mediaRequest && process.platform !== "darwin") app.quit();
});

async function registerAppProtocol() {
  const root = app.getAppPath();
  const clientDir = join(root, "dist", "client");
  const server = backend = new BackendClient(dataDir);
  await server.ready();

  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    if (request.method === "GET" || request.method === "HEAD") {
      const file = await staticFile(clientDir, url.pathname);
      if (file) return net.fetch(pathToFileURL(file).href);
    }
    // Log only method, path (no query) and status: bodies hold prompts, file contents and keys.
    const what = `${request.method} ${url.pathname}`;
    try {
      const response = await server.fetch(toServerRequest(request));
      if (response.status >= 500) log.error(`server ${what} -> ${response.status}`);
      return toAppResponse(response);
    } catch (err) {
      log.error(`server ${what} threw: ${describeError(err)}`);
      return new Response("Internal Server Error", { status: 500 });
    }
  });
}

// Node's URL parser gives app:// an opaque ("null") origin, which breaks the server's URL
// handling and same-origin checks. The server therefore sees an http origin; Origin/Referer and
// redirect Locations are translated in both directions.
const SERVER_ORIGIN = "http://app.local";

function swapOrigin(value: string, from: string, to: string): string {
  return value === from || value.startsWith(from + "/") ? to + value.slice(from.length) : value;
}

function toServerRequest(request: Request): Request {
  const headers = new Headers(request.headers);
  for (const name of ["origin", "referer"]) {
    const value = headers.get(name);
    if (value) headers.set(name, swapOrigin(value, ORIGIN, SERVER_ORIGIN));
  }
  // Chromium sends no Sec-Fetch-Site/Origin for custom-scheme requests, so the server's CSRF
  // check would reject every server function. Only this app's own pages can reach app:// (it
  // is not a web-reachable scheme and navigation elsewhere is blocked), so they are same-origin.
  headers.set("sec-fetch-site", "same-origin");
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return new Request(swapOrigin(request.url, ORIGIN, SERVER_ORIGIN), {
    method: request.method,
    headers,
    body: hasBody ? request.body : null,
    signal: request.signal,
    // Required by undici when the body is a stream.
    ...(hasBody ? { duplex: "half" } : {}),
  } as RequestInit);
}

function toAppResponse(response: Response): Response {
  const location = response.headers.get("location");
  if (!location) return response;
  const headers = new Headers(response.headers);
  headers.set("location", swapOrigin(location, SERVER_ORIGIN, ORIGIN));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function createWindow(): BrowserWindow {
  const bounds = resolveWindowBounds(
    loadWindowState(windowStateFile),
    screen.getAllDisplays().map((d) => d.workArea),
  );
  const win = new BrowserWindow({
    ...(bounds.x !== undefined && bounds.y !== undefined ? { x: bounds.x, y: bounds.y } : {}),
    width: bounds.width,
    height: bounds.height,
    minWidth: Math.min(MIN_SIZE.width, bounds.width),
    minHeight: Math.min(MIN_SIZE.height, bounds.height),
    title: "Character Prompt Studio",
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(dirname(fileURLToPath(import.meta.url)), "preload.cjs"),
    },
  });
  if (bounds.maximized) win.maximize();
  rememberWindowState(win);
  const home = devUrl ?? `${ORIGIN}/`;

  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    const mediaId = mediaIdFromUrl(url, home);
    if (mediaId) void openMediaInDefaultApp(win, url, mediaId);
    else openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isSameApp(url, home)) return;
    event.preventDefault();
    openExternal(url);
  });
  attachContextMenu(win);
  void win.loadURL(home);
  return win;
}

function attachContextMenu(win: BrowserWindow) {
  const contents = win.webContents;
  contents.on("context-menu", (_event, params) => {
    const template = buildContextMenuTemplate({
      params,
      packaged: app.isPackaged,
      actions: {
        replaceMisspelling: (word) => contents.replaceMisspelling(word),
        addToDictionary: (word) => contents.session.addWordToSpellCheckerDictionary(word),
        openLink: openExternal,
        copyText: (text) => clipboard.writeText(text),
        copyImage: () => contents.copyImageAt(params.x, params.y),
        inspect: () => contents.inspectElement(params.x, params.y),
      },
    });
    if (template.length) Menu.buildFromTemplate(template).popup({ window: win });
  });
}

function rememberWindowState(win: BrowserWindow) {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer);
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    const state: WindowState = { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() };
    saveWindowState(windowStateFile, state);
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  win.on("resize", later);
  win.on("move", later);
  win.on("maximize", later);
  win.on("unmaximize", later);
  win.on("close", save);
}

async function openMediaInDefaultApp(win: BrowserWindow, url: string, id: string) {
  try {
    const response = await net.fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const dir = join(app.getPath("temp"), "character-prompt-studio-media");
    await mkdir(dir, { recursive: true });
    const file = join(dir, mediaFileName(id, response.headers.get("content-type") ?? ""));
    await writeFile(file, new Uint8Array(await response.arrayBuffer()));
    const failure = await shell.openPath(file);
    if (failure) throw new Error(failure);
  } catch (error) {
    log.error(`open media ${id}: ${describeError(error)}`);
    if (!win.isDestroyed()) {
      void dialog.showMessageBox(win, {
        type: "error",
        message: "File tidak bisa dibuka",
        detail: "Tidak ada aplikasi di komputer ini yang bisa membuka file tersebut, atau file-nya tidak ditemukan.",
      });
    }
  }
}

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}
