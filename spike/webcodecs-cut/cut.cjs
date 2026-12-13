// Usage (needs mediabunny installed): SPIKE_MEDIA_DIR=/path/with/mp4s npx electron spike/webcodecs-cut/cut.cjs
// Also prints which H.264 encoder configs WebCodecs supports on this platform.
const { app, BrowserWindow } = require("electron");
setTimeout(() => { console.log("RESULT timeout"); process.exit(1); }, 120000);
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  await w.loadFile(`${__dirname}/cut.html`);
  const support = await w.webContents.executeJavaScript(`Promise.all(["prefer-hardware", "prefer-software"].map((hardwareAcceleration) =>
    VideoEncoder.isConfigSupported({ codec: "avc1.640028", width: 1080, height: 1920, bitrate: 8e6, framerate: 30, hardwareAcceleration }).then((r) => hardwareAcceleration + "=" + r.supported)))`);
  console.log(`PLATFORM ${process.platform}-${process.arch} electron ${process.versions.electron}: ${support.join(", ")}`);
  for (;;) {
    const r = await w.webContents.executeJavaScript("window.__results");
    if (r) { console.log(`RESULT ${r.join(" | ")}`); break; }
    await new Promise((res) => setTimeout(res, 300));
  }
  app.quit();
});
