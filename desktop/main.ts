// The window loads app:// assets here and sends dynamic requests to the local backend.
// In dev, ELECTRON_DEV_URL points the window at `vite dev`.
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, screen, shell } from "electron";
import { DEFAULT_LOCALE, resolveLocale, translate, type Locale } from "../src/core/locale.ts";
import { buildContextMenuTemplate } from "./context-menu.ts";
import { isSameApp, mediaFileName, mediaIdFromUrl } from "./open-media.ts";
import { accessSync, constants as fsConstants, existsSync, readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative } from "node:path";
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
import { backendAddress, recordInstalledVersion, recoverInterruptedUpdate } from "./backend-address.ts";
import { staticFile } from "./app-file.ts";
import { mcpServices } from "./backend-helpers.ts";
import { mcpLocation } from "./mcp-location.ts";
import { desktopRequestFlag, respondToDesktopOperation } from "./desktop-bridge.ts";
import { createDesktopBridgeHandler, DESKTOP_BRIDGE_OPERATIONS, type DesktopBridgeOperation } from "./mcp-desktop-tools.ts";
import { createAuthPort } from "./account/auth.ts";
import { accountUrl, DESKTOP_SCHEME } from "./account/config.ts";
import { AccountController } from "./account/controller.ts";
import { currentUpdatesBelow } from "./account/entitlement.ts";
import { deepLinkFrom, registerProtocol } from "./account/protocol.ts";

const SCHEME = "app";
const ORIGIN = `${SCHEME}://local`;
const devUrl = process.env.ELECTRON_DEV_URL;
const confirmationRequest = process.argv.find(arg => arg.startsWith("--prompt-studio-confirmation="))?.slice("--prompt-studio-confirmation=".length);
const credentialRequest = process.argv.find(arg => arg.startsWith("--prompt-studio-credential="))?.slice("--prompt-studio-credential=".length);
const mediaRequest = process.argv.find(arg => arg.startsWith("--prompt-studio-media="))?.slice("--prompt-studio-media=".length);
const desktopRequest = process.argv.find(arg => arg.startsWith(desktopRequestFlag))?.slice(desktopRequestFlag.length);
const helperMode = Boolean(confirmationRequest || credentialRequest || mediaRequest);
let headless = Boolean(desktopRequest);
let startupProtocol: Promise<void> | undefined;
let updaterStarted = false;
let activeDesktopRequests = 0;
let installRepliesPending = 0;
let quitAfterReply = false;
let idleDesktop: ReturnType<typeof setTimeout> | undefined;
let backend: BackendClient | undefined;
let currentLocale: Locale = DEFAULT_LOCALE;
// D29 account and gate. Undefined until the build has an account server (see account/config.ts).
let account: AccountController | undefined;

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
    dialog.showErrorBox(
      translate(currentLocale, "Terjadi kesalahan tak terduga", "Unexpected error"),
      translate(
        currentLocale,
        "Detailnya dicatat di log. Buka Bantuan → Buka Folder Log untuk melampirkannya pada laporan bug.",
        "Details were written to the log. Open Help → Open Log Folder to attach them to a bug report.",
      ),
    );
  }
});
process.on("unhandledRejection", (reason) => log.error(`unhandledRejection: ${describeError(reason)}`));

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  },
]);

if (helperMode) {
  const task = confirmationRequest
    ? import("./confirmation-helper.ts").then(helper => helper.runConfirmationHelper(confirmationRequest))
    : credentialRequest
      ? import("./credential-helper.ts").then(helper => helper.runCredentialHelper(credentialRequest))
      : import("./media-helper.ts").then(helper => helper.runMediaHelper(mediaRequest!));
  void task.then(() => app.exit(0)).catch(error => {
    console.error(describeError(error));
    app.exit(1);
  });
} else if (!app.requestSingleInstanceLock(desktopRequest ? { promptStudioRequest: desktopRequest } : undefined)) {
  app.quit();
} else {
  if (process.platform === "win32") app.setAppUserModelId("dev.tama.characterpromptstudio");
  const initialized = app.whenReady().then(start);
  void initialized.catch(err => {
    console.error(err);
    app.exit(1);
  });
  // macOS delivers the sign-in callback here, also on a cold start, so it is attached before ready.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    void initialized.then(() => openDeepLink(url)).catch(reportDesktopError);
  });
  app.on("second-instance", (_event, args, _directory, additional) => {
    if (additional && typeof additional === 'object' && 'promptStudioRequest' in additional &&
        typeof additional.promptStudioRequest === 'string') {
      const path = additional.promptStudioRequest;
      void initialized.then(() => serveDesktopRequest(path)).catch(reportDesktopError);
      return;
    }
    // Windows and Linux pass the sign-in callback to the running app as an argument.
    const link = deepLinkFrom(args, DESKTOP_SCHEME);
    void initialized.then(() => (link ? openDeepLink(link) : showDesktop())).catch(reportDesktopError);
  });
}

async function start() {
  if (app.commandLine.hasSwitch("user-data-dir")) process.env.PROMPT_STUDIO_ELECTRON_PROFILE = app.getPath("userData");
  const pathSource = loadLoginShellPath();
  configureBundledFfmpeg();
  await logStartup(pathSource);
  registerIpc();
  startAccount();
  applyApplicationMenu();
  if (desktopRequest) {
    void app.dock?.hide();
    await syncLocaleFromWorker(false);
    await updater.start(false).catch(reportDesktopError);
    void serveDesktopRequest(desktopRequest).catch(reportDesktopError);
  } else {
    if (await recoverInterruptedUpdate(await backendAddress(dataDir))) log.warn("updater: recovered an interrupted install");
    await showDesktop();
    const link = deepLinkFrom(process.argv, DESKTOP_SCHEME);
    if (link) await openDeepLink(link);
  }
  app.on("activate", () => {
    if (!activeDesktopRequests && BrowserWindow.getAllWindows().length === 0) void showDesktop().catch(reportDesktopError);
  });
}

function applyApplicationMenu(locale: Locale = currentLocale) {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      buildMenuTemplate({
        platform: process.platform,
        appName: app.getName(),
        packaged: app.isPackaged,
        locale,
        actions: { openAbout, openLogFolder: () => void openLogFolder() },
      }),
    ),
  );
}

function applyLocale(next: Locale) {
  const resolved = resolveLocale(next);
  if (resolved !== currentLocale) {
    currentLocale = resolved;
    applyApplicationMenu(resolved);
  }
  updater.setLocale(resolved);
}

async function syncLocaleFromWorker(connect = true): Promise<Locale> {
  try {
    const server = backend ??= new BackendClient(dataDir);
    const next = connect ? await server.locale() : await server.tryLocale();
    if (next) applyLocale(next);
  } catch {
    // Keep the last known locale if the worker is unavailable.
  }
  return currentLocale;
}

function reportDesktopError(error: unknown) { log.error(`desktop: ${describeError(error)}`); }

function startAccount() {
  const baseUrl = accountUrl();
  if (!baseUrl) return;
  account = new AccountController({
    dataDir,
    baseUrl,
    scheme: DESKTOP_SCHEME,
    auth: createAuthPort(baseUrl, DESKTOP_SCHEME, dataDir),
    // Node's fetch, like the Better Auth client: Chromium's net.fetch refuses a hand-set cookie header.
    fetch: (url, init) => fetch(url, init),
    device: { hostname: hostname(), os: process.platform },
    log,
  });
  account.onChange((state) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.accountChanged, state);
  });
  // A source build with its own data folder runs next to the installed app, which keeps the sign-in link.
  // Sign-in there uses the pasted code.
  if (app.isPackaged || !process.env.PROMPT_STUDIO_DATA_DIR) {
    void registerProtocol(DESKTOP_SCHEME, {
      platform: process.platform,
      packaged: app.isPackaged,
      appImage: process.env.APPIMAGE,
      execPath: process.execPath,
      appPath: app.getAppPath(),
      setAsDefaultProtocolClient: (scheme, path, args) =>
        path ? app.setAsDefaultProtocolClient(scheme, path, args) : app.setAsDefaultProtocolClient(scheme),
      log,
    }).catch(reportDesktopError);
  }
  void account.start().catch(reportDesktopError);
}

/** The browser handed sign-in back to the app: finish it and bring the window forward. */
async function openDeepLink(url: string) {
  await showDesktop();
  if (account && !(await account.handleDeepLink(url))) log.warn("account: ignored a link that is not a sign-in callback");
}

async function showDesktop() {
  const wasHeadless = headless;
  headless = false;
  clearTimeout(idleDesktop);
  if (!devUrl) {
    await (startupProtocol ??= registerAppProtocol());
    await syncLocaleFromWorker(true);
  } else {
    void syncLocaleFromWorker(false);
  }
  const win = BrowserWindow.getAllWindows()[0];
  if (wasHeadless) await app.dock?.show();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } else createWindow();
  if (!updaterStarted) {
    updaterStarted = true;
    void updater.start().catch(reportDesktopError);
  }
}

async function serveDesktopRequest(path: string) {
  clearTimeout(idleDesktop);
  activeDesktopRequests++;
  let install = false;
  try {
    await respondToDesktopOperation(path, dataDir, async (request, signal) => {
      // D51: from the backend worker, not an MCP tool. It holds no session of its own.
      if (request.operation === 'sync_trial') return account ? account.syncTrial() : 'offline';
      const operation = request.operation as DesktopBridgeOperation;
      if (!DESKTOP_BRIDGE_OPERATIONS.includes(operation)) throw new Error('Operasi desktop tidak dikenal.');
      await syncLocaleFromWorker(true);
      install = operation === 'install_update';
      if (install) installRepliesPending++;
      return desktopBridge(operation, request.data, signal);
    });
  } finally {
    activeDesktopRequests--;
    if (install && --installRepliesPending === 0 && quitAfterReply) app.quit();
    if (headless && activeDesktopRequests === 0) {
      idleDesktop = setTimeout(() => app.quit(), 5 * 60_000);
    }
  }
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

function isWritable(dir: string): boolean {
  try {
    accessSync(dir, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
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
  downloadPage: accountUrl(),
  fetch: (url) =>
    net.fetch(url, url.startsWith("https://api.github.com/") ? { headers: { Accept: "application/vnd.github+json" } } : undefined),
  run: async (cmd, args) => ({ stdout: (await execFileAsync(cmd, args)).stdout }),
  isWritable,
  log,
  native: () => createNativeUpdater(log, () => currentLocale),
  getLocale: () => currentLocale,
  updatesBelow: () => currentUpdatesBelow(dataDir),
  async beforeInstall() {
    try { return await (backend ??= new BackendClient(dataDir)).pauseForUpdate(true, currentLocale); }
    catch (error) {
      if (error instanceof InstallFailed) throw error;
      const text = { id: "Backend Prompt Studio belum siap diperbarui.", en: "Prompt Studio backend is not ready to update." };
      throw new InstallFailed(
        error instanceof Error ? error.message : translate(currentLocale, text.id, text.en),
        error instanceof Error ? undefined : text,
      );
    }
  },
  // Older copies that were not replaced (an extracted AppImage) stop with instructions to re-extract.
  afterInstalled: async (version) => recordInstalledVersion(await backendAddress(dataDir), version),
  quit: () => app.quit(),
});
updater.onChange((state) => {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.updateChanged, state);
});

const desktopBridge = createDesktopBridgeHandler({
  getInfo: () => ({ ...desktopInfo(), version: app.getVersion(), windowOpen: BrowserWindow.getAllWindows().some(win => win.isVisible()) }),
  updater,
  getLocale: () => currentLocale,
  async openMedia(uploadId, signal) {
    const server = backend ??= new BackendClient(dataDir);
    const result = await server.fetch(new Request('http://app.local/desktop/media-path', {
      method: 'POST', body: JSON.stringify({ uploadId }), headers: { 'content-type': 'application/json' }, signal,
    }), 'mcp');
    if (!result.ok) {
      await result.body?.cancel();
      throw new Error('Media Galeri tidak ditemukan atau tidak dapat dibuka.');
    }
    const { path } = await result.json() as { path: string };
    const original = await realpath(path);
    const mediaDir = await realpath(join(dataDir, 'media'));
    const rel = relative(mediaDir, original);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('File berada di luar Galeri Prompt Studio.');
    signal?.throwIfAborted();
    return await shell.openPath(original) === '';
  },
  async openLogFolder(signal) {
    signal?.throwIfAborted();
    return openLogFolder();
  },
  authorize: (request, signal) => mcpServices(signal ?? AbortSignal.timeout(35_000), { getLocale: () => syncLocaleFromWorker(true) }).confirm(request),
});

function registerIpc() {
  // Only this app's own pages may call the bridge.
  const trusted = (event: Electron.IpcMainInvokeEvent) => {
    try {
      const sender = new URL(event.senderFrame?.url ?? "");
      return devUrl ? sender.origin === new URL(devUrl).origin : sender.protocol === `${SCHEME}:` && sender.host === 'local';
    } catch {
      return false;
    }
  };
  ipcMain.handle(IPC.info, (event) => (trusted(event) ? desktopInfo() : null));
  ipcMain.handle(IPC.mcpLocation, (event, localeArg: unknown) =>
    trusted(event)
      ? mcpLocation({
          platform: process.platform,
          execPath: process.execPath,
          appPath: app.getAppPath(),
          env: process.env,
          isWritable,
          locale: localeArg === "en" || localeArg === "id" ? localeArg : currentLocale,
        })
      : null,
  );
  ipcMain.handle(IPC.setLocale, (event, value: unknown) => {
    if (!trusted(event)) return;
    if (value === "en" || value === "id") applyLocale(value);
  });
  ipcMain.handle(IPC.openLogFolder, (event) => (trusted(event) ? openLogFolder() : false));
  ipcMain.handle(IPC.updateState, (event) => (trusted(event) ? updater.state() : null));
  ipcMain.handle(IPC.updateCheck, (event) => (trusted(event) ? updater.check() : null));
  ipcMain.handle(IPC.updateInstall, (event) => (trusted(event) ? updater.install() : false));
  ipcMain.handle(IPC.updateSetPrerelease, (event, value: unknown) =>
    trusted(event) && typeof value === "boolean" ? updater.setAllowPrerelease(value) : null,
  );
  ipcMain.handle(IPC.accountState, (event) => (trusted(event) ? account?.state() ?? null : null));
  ipcMain.handle(IPC.accountSignIn, (event) => (trusted(event) ? account?.signIn() : undefined));
  ipcMain.handle(IPC.accountCancelSignIn, (event) => (trusted(event) ? account?.cancelSignIn() : undefined));
  ipcMain.handle(IPC.accountEnterCode, (event, code: unknown) =>
    trusted(event) && typeof code === "string" && code.trim() ? account?.completeSignIn(code) : undefined,
  );
  ipcMain.handle(IPC.accountSignOut, (event) => (trusted(event) ? account?.signOut() : undefined));
  ipcMain.handle(IPC.accountRefresh, (event) => (trusted(event) ? account?.refresh() : undefined));
  ipcMain.handle(IPC.accountDevices, (event) => (trusted(event) ? account?.loadDevices() : undefined));
  ipcMain.handle(IPC.accountRelease, (event, deviceId: unknown) =>
    trusted(event) && typeof deviceId === "string" && deviceId ? account?.releaseDevice(deviceId) : undefined,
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
  if (!helperMode && process.platform !== "darwin") app.quit();
});
app.on('before-quit', event => {
  if (!installRepliesPending) return;
  event.preventDefault();
  quitAfterReply = true;
});

async function registerAppProtocol() {
  const root = app.getAppPath();
  const clientDir = join(root, "dist", "client");
  const server = backend ??= new BackendClient(dataDir);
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
  win.on("focus", () => { void syncLocaleFromWorker(false); });
  void win.loadURL(home);
  return win;
}

function attachContextMenu(win: BrowserWindow) {
  const contents = win.webContents;
  contents.on("context-menu", (_event, params) => {
    const template = buildContextMenuTemplate({
      params,
      packaged: app.isPackaged,
      locale: currentLocale,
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
        message: translate(currentLocale, "File tidak bisa dibuka", "Unable to open file"),
        detail: translate(
          currentLocale,
          "Tidak ada aplikasi di komputer ini yang bisa membuka file tersebut, atau file-nya tidak ditemukan.",
          "No application on this computer can open this file, or the file could not be found.",
        ),
      });
    }
  }
}

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}
