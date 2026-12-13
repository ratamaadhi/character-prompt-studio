// CI check for D23: cutting and frame grabbing run in the UI through WebCodecs, so every desktop platform
// must offer an H.264 encoder. Usage: electron scripts/webcodecs-check/main.cjs (Linux CI: under xvfb-run).
const { app, BrowserWindow } = require("electron");
if (process.platform === "linux") app.commandLine.appendSwitch("no-sandbox");
const fail = (message) => { console.error(`webcodecs-check: ${message}`); app.exit(1); };
setTimeout(() => fail("timed out"), 120_000).unref();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await w.loadFile(`${__dirname}/check.html`);
  let report;
  while (!(report = await w.webContents.executeJavaScript("window.__report"))) await new Promise((r) => setTimeout(r, 200));
  console.log(`webcodecs-check ${process.platform}-${process.arch} electron ${process.versions.electron}: ${JSON.stringify(report)}`);
  if (!report.ok) return fail("H.264 trim or frame grab failed");
  app.exit(0);
});
