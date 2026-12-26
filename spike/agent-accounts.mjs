// Spike: installs Codex and Antigravity from their official sources into a temp folder and checks
// that an empty account folder is signed out. Never touches the system logins.
//   node spike/agent-accounts.mjs           no login needed (CI)
//   node spike/agent-accounts.mjs --login   also signs in to Google in the browser and compares the
//                                           isolated account with the system one
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { platform, arch } = process;
const root = mkdtempSync(join(tmpdir(), "agent-accounts-"));
let failed = false;
const check = (name, ok, detail = "") => {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const redact = (text) => text.replace(/[\w.+-]+@[\w.-]+/g, "<email>");

async function get(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${new URL(url).host}`);
  return response;
}

async function install(name, url, algorithm, expected) {
  const dir = join(root, name);
  mkdirSync(dir);
  const data = Buffer.from(await (await get(url)).arrayBuffer());
  const actual = createHash(algorithm).update(data).digest("hex");
  check(`${name} ${algorithm}`, actual === expected, `${Math.round(data.length / 1048576)} MB`);
  if (actual !== expected) throw new Error(`${name} checksum mismatch`);
  if (new URL(url).pathname.endsWith(".tar.gz")) {
    writeFileSync(join(dir, "download.tar.gz"), data);
    // A relative name: GNU tar on Windows reads "C:" as a remote host.
    const tar = spawnSync("tar", ["-xzf", "download.tar.gz"], { cwd: dir, encoding: "utf8" });
    if (tar.status !== 0) throw new Error(`tar: ${tar.stderr}`);
    rmSync(join(dir, "download.tar.gz"));
  } else {
    writeFileSync(join(dir, `${name}.exe`), data);
  }
  const files = readdirSync(dir);
  const file = files.find((f) => /^(antigravity|agy|codex)(-(x86_64|aarch64)[\w-]*)?(\.exe)?$/.test(f));
  if (!file) throw new Error(`${name}: no program in ${files.join(", ")}`);
  chmodSync(join(dir, file), 0o755);
  return join(dir, file);
}

async function installCodex() {
  const cpu = arch === "arm64" ? "aarch64" : "x86_64";
  const target = { darwin: "apple-darwin", linux: "unknown-linux-musl", win32: "pc-windows-msvc.exe" }[platform];
  const token = process.env.GITHUB_TOKEN;
  const release = await (await get("https://api.github.com/repos/openai/codex/releases/latest", token ? { authorization: `Bearer ${token}` } : {})).json();
  const name = `codex-${cpu}-${target}.tar.gz`;
  const asset = release.assets.find((a) => a.name === name);
  if (!asset?.digest?.startsWith("sha256:")) throw new Error(`No ${name} with a digest in ${release.tag_name}`);
  return install("codex", asset.browser_download_url, "sha256", asset.digest.slice(7));
}

async function installAntigravity() {
  const os = platform === "win32" ? "windows" : platform;
  const manifest = await (await get(`https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/${os}_${arch === "arm64" ? "arm64" : "amd64"}.json`)).json();
  return install("antigravity", manifest.url, "sha512", manifest.sha512);
}

function testCodex(command) {
  const home = join(root, "codex-account");
  mkdirSync(home);
  writeFileSync(join(home, "config.toml"), 'cli_auth_credentials_store = "file"\n');
  const run = (...args) => spawnSync(command, args, { encoding: "utf8", timeout: 30_000, env: { ...process.env, CODEX_HOME: home } });
  const version = run("--version");
  check("codex runs", version.status === 0, version.stdout?.trim() || version.error?.message || version.stderr?.trim());
  const status = run("login", "status");
  const output = `${status.stdout}${status.stderr}`.trim();
  check("codex empty account is signed out", /not logged in/i.test(output), redact(output));
}

/** Opens an ACP session in an account folder; optionally signs in first. */
function antigravitySession(command, dir, { login = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, ["acp", "--gemini-dir", dir, "--sandbox", "--include-default-customizations=false"], {
      cwd: root,
      env: { ...process.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true", AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
    });
    let buffer = "";
    let stderr = "";
    let result;
    const timer = setTimeout(() => finish({ error: "timed out" }), login ? 600_000 : 45_000);
    const finish = (value) => { result ??= value; clearTimeout(timer); child.kill(); };
    const send = (id, method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    const open = () => send(3, "session/new", { cwd: root, mcpServers: [] });
    child.stdin.on("error", () => {});
    child.on("error", (error) => { clearTimeout(timer); resolve({ error: error.message }); });
    // Resolve on close, so Windows has released the files before cleanup.
    child.on("close", (code) => { clearTimeout(timer); resolve(result ?? { error: `exit ${code} ${redact(stderr).slice(-400)}` }); });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.method) continue;
        if (message.id === 1) login ? send(2, "authenticate", { methodId: "oauth-personal" }) : open();
        else if (message.id === 2) message.error ? finish({ error: message.error.message }) : open();
        else if (message.id === 3) finish(message.error ? { error: message.error.message } : { session: true });
      }
    });
    send(1, "initialize", { protocolVersion: 1, clientCapabilities: {} });
  });
}

async function testAntigravity(command) {
  const dir = join(root, "antigravity-account");
  const token = join(dir, "antigravity-cli", "antigravity-oauth-token");
  mkdirSync(dir);
  const before = await antigravitySession(command, dir);
  check("antigravity empty account is signed out", before.error === "Authentication required", before.error ?? "session opened: it used another login");
  check("antigravity uses the account folder", existsSync(join(dir, "antigravity-cli")));
  if (!process.argv.includes("--login") || failed) return;

  const systemStatus = () => spawnSync(command, ["login", "--status"], { encoding: "utf8", timeout: 30_000 }).stdout?.trim() ?? "";
  const systemBefore = systemStatus();
  console.log(`\nSystem login: ${systemBefore ? "yes" : "no (sign in to agy first for a complete test)"}\nSign in with Google in the browser...`);
  const signedIn = await antigravitySession(command, dir, { login: true });
  check("antigravity signs in from the app", signedIn.session === true, signedIn.error);
  check("token is stored in the account folder", existsSync(token));
  const other = join(root, "antigravity-other");
  mkdirSync(other);
  const second = await antigravitySession(command, other);
  check("another empty account is still signed out", second.error === "Authentication required", second.error);
  check("system login is unchanged", systemStatus() === systemBefore);
}

console.log(`${platform} ${arch}, node ${process.version}`);
try {
  // Independent downloads and tests: run both agents at once.
  const runs = await Promise.allSettled([installCodex().then(testCodex), installAntigravity().then(testAntigravity)]);
  for (const run of runs) if (run.status === "rejected") check("run", false, run.reason?.message);
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exitCode = failed ? 1 : 0;
