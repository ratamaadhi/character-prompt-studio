// Spike: OpenCode runner. Usage: node spike/opencode.mjs [provider/model]
// Attaches fixture.png via -f, disables all tools via OPENCODE_CONFIG_CONTENT
// with --standalone, extracts assistant text from --format json NDJSON events,
// writes it to spike/results/opencode.out, and runs spike/check.mjs on it.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const model = process.argv[2] ?? "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b";
const TIMEOUT_MS = 180_000;

const prompt = readFileSync(join(here, "prompt.txt"), "utf8").trim();
const fixturePath = join(here, "fixture.png");

const args = [
  "run",
  "--standalone",
  "--archived",
  "--format",
  "json",
  "-m",
  model,
  "-f",
  fixturePath,
  "--",
  prompt,
];

const env = {
  ...process.env,
  OPENCODE_DISABLE_PROJECT_CONFIG: "1",
  OPENCODE_DISABLE_CLAUDE_CODE: "1",
  OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: "1",
  OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: "1",
  OPENCODE_CONFIG_CONTENT: JSON.stringify({
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
    automations: false,
    snapshots: false,
  }),
};

const cwd = mkdtempSync(join(tmpdir(), "ps-opencode-"));
const started = Date.now();

function run() {
  return new Promise((resolve, reject) => {
    // detached: own process group, so a timeout kills the private server too
    const child = spawn("opencode", args, {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    }, TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ out, err, code, timedOut });
    });
  });
}

let res;
try {
  res = await run();
  console.log("files left in job dir:", readdirSync(cwd).length);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}

const events = res.out
  .split("\n")
  .filter(Boolean)
  .flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });

const sessionID = events.find((e) => e.sessionID)?.sessionID ?? null;
const text = events
  .filter((e) => e.type === "text")
  .map((e) => e.part?.text ?? "")
  .join("");
const toolCalls = events
  .filter((e) => e.type === "tool_use")
  .map((e) => e.part?.tool ?? "unknown");
const errors = events
  .filter((e) => e.type === "error")
  .map((e) => e.error);
const stepFinishes = events.filter((e) => e.type === "step_finish");

const tokenUsage = stepFinishes.reduce(
  (acc, e) => {
    const t = e.part?.tokens;
    if (!t) return acc;
    acc.input += t.input ?? 0;
    acc.output += t.output ?? 0;
    acc.reasoning += t.reasoning ?? 0;
    acc.cacheRead += t.cache?.read ?? 0;
    acc.cacheWrite += t.cache?.write ?? 0;
    return acc;
  },
  { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
);

console.log(
  JSON.stringify(
    {
      exitCode: res.code,
      timedOut: res.timedOut,
      wallMs: Date.now() - started,
      model,
      sessionID,
      eventTypes: events.map((e) => e.type),
      toolCalls,
      errors,
      finishReasons: stepFinishes.map((e) => e.part?.reason ?? null),
      tokenUsage: stepFinishes.some((e) => e.part?.tokens) ? tokenUsage : null,
      textLength: text.length,
    },
    null,
    2,
  ),
);

if (res.timedOut || res.code !== 0 || errors.length > 0 || !text.trim()) {
  console.error("FAIL: no assistant text", res.err.slice(0, 2000));
  process.exit(1);
}

mkdirSync(join(here, "results"), { recursive: true });
const outFile = join(here, "results", "opencode.out");
writeFileSync(outFile, text.trim() + "\n");
process.exit(
  spawnSync(process.execPath, [join(here, "check.mjs"), outFile], { stdio: "inherit" }).status ?? 1,
);
