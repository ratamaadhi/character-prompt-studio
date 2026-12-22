// D29 stage 0 spike: does the OS hand a custom-protocol callback to our Electron app on
// macOS, Windows (NSIS) and Linux AppImage, both while the app runs and from a cold start?
// Every event is appended as one JSON line to ~/promptstudio-spike.log so CI can assert on it.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const SCHEME = "promptstudio-spike";
const LOG = path.join(os.homedir(), "promptstudio-spike.log");

function log(event, data = {}) {
  fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, platform: process.platform, event, ...data }) + "\n");
}

function urlFrom(argv) {
  return argv.find(arg => arg.startsWith(`${SCHEME}://`));
}

let win;
function show(url) {
  if (!win) return;
  win.webContents.executeJavaScript(`document.body.textContent = ${JSON.stringify(`last callback: ${url ?? "none"}`)}`);
  if (win.isMinimized()) win.restore();
  win.focus();
}

// xdg-open in generic mode (xdg-utils 1.1.3, Ubuntu 22.04) reads a quoted Exec path as an empty command,
// so the path is quoted only when it holds characters that require it.
function execPath(file) {
  return /[\s"'\\$`]/.test(file) ? `"${file.replace(/(["`$\\])/g, "\\$1")}"` : file;
}

// Linux AppImage: the embedded .desktop file is never installed, so the OS cannot find a handler.
// Variant B writes one that points at $APPIMAGE and registers it for the scheme.
function registerAppImageHandler() {
  const appImage = process.env.APPIMAGE;
  if (process.platform !== "linux" || !appImage) return { skipped: true };
  const dir = path.join(os.homedir(), ".local/share/applications");
  const file = "promptstudio-spike.desktop";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), [
    "[Desktop Entry]",
    "Type=Application",
    "Name=PromptStudio Deeplink Spike",
    `Exec=${execPath(appImage)} --no-sandbox %u`,
    "Terminal=false",
    "NoDisplay=true",
    `MimeType=x-scheme-handler/${SCHEME};`,
    "",
  ].join("\n"));
  const results = {};
  for (const [cmd, args] of [["xdg-mime", ["default", file, `x-scheme-handler/${SCHEME}`]], ["update-desktop-database", [dir]]]) {
    try {
      execFileSync(cmd, args, { stdio: "pipe" });
      results[cmd] = "ok";
    } catch (error) {
      results[cmd] = String(error.message).split("\n")[0];
    }
  }
  return results;
}

// open-url must be attached before ready: macOS delivers the cold-start URL through it.
app.on("open-url", (event, url) => {
  event.preventDefault();
  log("open-url", { url });
  show(url);
});

if (!app.requestSingleInstanceLock()) {
  log("second-instance-exit", { argv: process.argv });
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const url = urlFrom(argv);
    log("second-instance", { url, argv });
    show(url);
  });

  const registered = app.setAsDefaultProtocolClient(SCHEME);
  const appImage = process.env.SPIKE_APPIMAGE_DESKTOP === "1" ? registerAppImageHandler() : undefined;
  log("start", {
    argv: process.argv,
    coldStartUrl: urlFrom(process.argv),
    setAsDefaultProtocolClient: registered,
    isDefaultProtocolClient: app.isDefaultProtocolClient(SCHEME),
    appImage,
  });

  app.whenReady().then(() => {
    win = new BrowserWindow({ width: 480, height: 160, title: "PromptStudio Deeplink Spike" });
    win.loadURL("data:text/html,<body style='font:14px system-ui;padding:16px'>waiting</body>");
    win.webContents.once("did-finish-load", () => show(urlFrom(process.argv)));
  });
  app.on("window-all-closed", () => app.quit());
}
