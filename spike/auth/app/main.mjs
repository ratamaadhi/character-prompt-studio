// D29 stage 0b spike, Electron main process. Uses the Better Auth Electron client WITHOUT setupMain():
// setupMain() takes its own single-instance lock (and quits when it fails), rewrites CSP for every
// response and matches the callback path exactly, all of which clash with desktop/main.ts. Here the app
// keeps its own lock and deep-link handling, as the real app would, and calls requestAuth/authenticate.
import { app, BrowserWindow, ipcMain } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAuthClient } from "better-auth/client";
import { electronClient } from "@better-auth/electron/client";

const SCHEME = "promptstudio-spike";
const BASE_URL = "http://localhost:3000";
const LOG = path.join(os.homedir(), "promptstudio-auth-spike.log");

function log(event, data = {}) {
  fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, event, ...data }) + "\n");
}

// Plain JSON file in userData; the plugin encrypts the session cookie with safeStorage before writing.
function fileStorage(file) {
  const read = () => {
    try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; }
  };
  return {
    getItem: key => read()[key] ?? null,
    setItem: (key, value) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...read(), [key]: value }));
    },
  };
}

const authClient = createAuthClient({
  baseURL: BASE_URL,
  plugins: [
    electronClient({
      signInURL: `${BASE_URL}/sign-in`,
      protocol: { scheme: SCHEME },
      storage: fileStorage(path.join(app.getPath("userData"), "auth.json")),
    }),
  ],
});

let win;
const send = (channel, payload) => win?.webContents.send(channel, payload);

async function refreshUser() {
  const { data, error } = await authClient.getSession();
  log("session", { user: data?.user ? { id: data.user.id, email: data.user.email, name: data.user.name } : null, error: error?.message });
  send("user", data?.user ?? null);
}

// Parsed as a URL on purpose: Windows may add "/" before "?" or "#", so the path is not compared.
async function handleDeepLink(raw) {
  let url;
  try { url = new URL(raw); } catch { return; }
  if (url.protocol !== `${SCHEME}:`) return;
  log("deep-link", { pathname: url.pathname, host: url.host, hasToken: url.hash.startsWith("#token=") });
  if (!url.hash.startsWith("#token=")) return;
  await authenticate(decodeURIComponent(url.hash.slice("#token=".length)));
}

async function authenticate(token) {
  try {
    await authClient.authenticate({ token, fetchOptions: { throw: true } });
    log("authenticated");
  } catch (error) {
    log("auth-error", { message: error?.message ?? String(error) });
    send("error", error?.message ?? String(error));
  }
  await refreshUser();
}

const urlFrom = argv => argv.find(arg => arg.startsWith(`${SCHEME}:`));

app.on("open-url", (event, url) => {
  event.preventDefault();
  void app.whenReady().then(() => handleDeepLink(url));
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
    const url = urlFrom(argv);
    if (url) void handleDeepLink(url);
  });
  log("start", { setAsDefaultProtocolClient: app.setAsDefaultProtocolClient(SCHEME) });

  ipcMain.handle("sign-in", (_event, provider) => authClient.requestAuth(provider ? { provider } : undefined));
  ipcMain.handle("enter-code", (_event, code) => authenticate(code.trim()));
  ipcMain.handle("sign-out", async () => {
    await authClient.signOut();
    await refreshUser();
  });
  ipcMain.handle("refresh", () => refreshUser());

  app.whenReady().then(async () => {
    win = new BrowserWindow({
      width: 520,
      height: 420,
      title: "PromptStudio Auth Spike",
      webPreferences: { preload: path.join(__dirname, "preload.cjs") },
    });
    await win.loadFile(path.join(__dirname, "..", "app", "index.html"));
    await refreshUser();
    const url = urlFrom(process.argv);
    if (url) await handleDeepLink(url);
  });
  app.on("window-all-closed", () => app.quit());
}
