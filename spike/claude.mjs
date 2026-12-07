// Spike: Claude Code runner. Usage: node spike/claude.mjs [model]
// Sends fixture.png as a base64 image block over stdin, enforces schema.json with
// --json-schema, writes the structured result to results/claude.out, runs check.mjs.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const model = process.argv[2] ?? "haiku";
const TIMEOUT_MS = 180_000;

const schema = JSON.stringify(JSON.parse(readFileSync(join(here, "schema.json"), "utf8")));
const prompt = readFileSync(join(here, "prompt.txt"), "utf8").trim();
const image = readFileSync(join(here, "fixture.png")).toString("base64");

const args = [
  "-p",
  "--input-format", "stream-json",
  "--output-format", "stream-json", // required by stream-json input
  "--verbose", // required by stream-json output in print mode
  "--json-schema", schema, // inline JSON, not a file path
  "--model", model,
  "--tools", "", // no built-in tools
  "--strict-mcp-config", // no MCP servers
  "--safe-mode", // no CLAUDE.md, hooks, skills, plugins; auth still works
  "--disable-slash-commands",
  "--permission-mode", "dontAsk",
  "--permission-prompts", "none",
  "--no-session-persistence",
  "--system-prompt", "You analyze reference images and answer with structured data.",
];

const stdin =
  JSON.stringify({
    type: "user",
    message: {
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: image } },
        { type: "text", text: prompt },
      ],
    },
  }) + "\n";

// Don't let a parent Claude Code session leak into the child (only matters when
// this spike is run from inside Claude Code). Auth variables are kept.
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION)$/.test(key)) delete env[key];
  else if (/^CLAUDE_CODE_(ENTRYPOINT|SESSION|CHILD|MESSAGING|TASK|EXECPATH|STARTER)/.test(key)) delete env[key];
}

const cwd = mkdtempSync(join(tmpdir(), "ps-claude-"));
const started = Date.now();

function run() {
  return new Promise((resolve, reject) => {
    // detached: own process group, so a timeout kills grandchildren too
    const child = spawn("claude", args, { cwd, env, detached: true });
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      process.kill(-child.pid, "SIGKILL");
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
    child.stdin.on("error", () => {}); // CLI may exit before reading stdin
    child.stdin.end(stdin);
  });
}

let res;
try {
  res = await run();
  console.log("files left in job dir:", readdirSync(cwd).length);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}

const events = res.out.split("\n").filter(Boolean).flatMap((line) => {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
});
const init = events.find((e) => e.type === "system" && e.subtype === "init");
const result = events.findLast((e) => e.type === "result");
const toolCalls = events
  .filter((e) => e.type === "assistant")
  .flatMap((e) => e.message.content)
  .filter((c) => c.type === "tool_use")
  .map((c) => c.name);

console.log(
  JSON.stringify(
    {
      exitCode: res.code,
      timedOut: res.timedOut,
      wallMs: Date.now() - started,
      init: init && {
        model: init.model,
        tools: init.tools,
        mcp_servers: init.mcp_servers,
        permissionMode: init.permissionMode,
      },
      toolCalls,
      result: result && {
        subtype: result.subtype,
        is_error: result.is_error,
        num_turns: result.num_turns,
        duration_ms: result.duration_ms,
        duration_api_ms: result.duration_api_ms,
        stop_reason: result.stop_reason,
        hasStructuredOutput: result.structured_output !== undefined,
        resultText: result.result,
        usage: result.usage,
        modelUsage: result.modelUsage,
      },
    },
    null,
    2,
  ),
);

if (res.timedOut || res.code !== 0 || !result || result.is_error || result.structured_output === undefined) {
  console.error("FAIL: no structured output", res.err.slice(0, 2000));
  process.exit(1);
}

mkdirSync(join(here, "results"), { recursive: true });
const outFile = join(here, "results", "claude.out");
writeFileSync(outFile, JSON.stringify(result.structured_output, null, 2) + "\n");
process.exit(spawnSync(process.execPath, [join(here, "check.mjs"), outFile], { stdio: "inherit" }).status ?? 1);
