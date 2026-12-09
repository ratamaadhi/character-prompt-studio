// Electron main process: serves the built TanStack Start app over the app:// scheme (no port is
// opened) and shows it in a window. In dev, ELECTRON_DEV_URL points the window at `vite dev`.
import { app, BrowserWindow, net, protocol, shell } from "electron";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join, relative, resolve, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { loadLoginShellPath } from "./shell-path.ts";

const SCHEME = "app";
const ORIGIN = `${SCHEME}://local`;
const devUrl = process.env.ELECTRON_DEV_URL;

app.setName("Character Prompt Studio");

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  },
]);

if (!app.requestSingleInstanceLock()) {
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
  loadLoginShellPath();
  configureBundledFfmpeg();
  if (!devUrl) await registerAppProtocol();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

function configureBundledFfmpeg() {
  if (!app.isPackaged) return;
  const dir = join(process.resourcesPath, "ffmpeg");
  if (existsSync(dir)) process.env.PROMPT_STUDIO_FFMPEG_DIR = dir;
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

interface ServerEntry {
  fetch(request: Request): Promise<Response> | Response;
}

async function registerAppProtocol() {
  const root = app.getAppPath();
  const clientDir = join(root, "dist", "client");
  const serverPath = join(root, "dist", "server", "server.js");
  const server = (await import(pathToFileURL(serverPath).href)).default as ServerEntry;

  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    if (request.method === "GET" || request.method === "HEAD") {
      const file = await staticFile(clientDir, url.pathname);
      if (file) return net.fetch(pathToFileURL(file).href);
    }
    return toAppResponse(await server.fetch(toServerRequest(request)));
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

/** Resolve a request path to a file inside `dir`, or undefined (also for paths escaping `dir`). */
async function staticFile(dir: string, pathname: string): Promise<string | undefined> {
  if (pathname === "/") return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  const file = resolve(dir, "." + decoded);
  const rel = relative(dir, file);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  try {
    return (await stat(file)).isFile() ? file : undefined;
  } catch {
    return undefined;
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    title: "Character Prompt Studio",
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const home = devUrl ?? `${ORIGIN}/`;
  const allowedOrigin = new URL(home).origin;

  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin === allowedOrigin) return;
    event.preventDefault();
    openExternal(url);
  });
  void win.loadURL(home);
}

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}
