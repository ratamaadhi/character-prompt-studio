// Bounding box spike runner.
// Usage:
//   node spike/bbox/run.mjs [--runner <id>] [--image <name>] [--concurrency <n>]
//
// Runs each requested runner (claude-code, codex, opencode, antigravity, openai-compatible)
// on the fixture images in spike/bbox/fixtures/ and writes spike/bbox/out/<runner>-<image>.json.

import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const outDir = join(here, "out");
const fixturesDir = join(here, "fixtures");
const TIMEOUT_MS = 180_000;

const RUNNERS = ["claude-code", "codex", "opencode", "antigravity", "openai-compatible"];
const IMAGES = ["collage", "city", "alley", "pov"];

const SYSTEM_PROMPT =
  "You analyze reference images and locate visible elements with accurate normalized bounding boxes. Answer with JSON only and do not use any tools.";

const USER_PROMPT = [
  "Look at the attached image. List the visible elements (individual panels, props, figures, scenery, graphics, subjects, outfits, and major text blocks) with their bounding boxes.",
  "Return ONLY a JSON object matching:",
  '{"elements": [{"kind": "panel"|"prop"|"figure"|"scenery"|"graphic"|"subject"|"outfit"|"text", "description": string, "box": [x0, y0, x1, y1]}]}',
  "Rules:",
  "- box must be [x0, y0, x1, y1] normalized to integers 0..1000 with origin at the top-left corner (0,0) and bottom-right at (1000,1000), where x0 < x1 and y0 < y1.",
  "- For dense collages, list individual panels, cutouts, props, and major text blocks separately rather than merging them.",
  "- Include small visible figures/silhouettes and distinct background buildings, trees, balconies, or wires when present.",
  "- Keep each description concise (under 15 words).",
  "- Do not use any tools.",
].join("\n");

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["elements"],
  properties: {
    elements: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "description", "box"],
        properties: {
          kind: {
            type: "string",
            enum: ["panel", "prop", "figure", "scenery", "graphic", "subject", "outfit", "text"],
          },
          description: { type: "string" },
          box: {
            type: "array",
            items: { type: "number" },
          },
        },
      },
    },
  },
};

function loadDotEnv() {
  const env = { ...process.env };
  const dotEnvPath = join(repoRoot, ".env");
  if (!existsSync(dotEnvPath)) return env;
  try {
    for (const line of readFileSync(dotEnvPath, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
  return env;
}

function firstJsonObject(s) {
  if (typeof s !== "string") return null;
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

function parseElementsJson(value) {
  if (value && typeof value === "object" && Array.isArray(value.elements)) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.elements)) return parsed;
  } catch {}
  const sub = firstJsonObject(trimmed);
  if (sub) {
    try {
      const parsed = JSON.parse(sub);
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.elements)) return parsed;
    } catch {}
  }
  return null;
}

async function commandExists(cmd) {
  try {
    await execFileAsync("which", [cmd]);
    return true;
  } catch {
    return false;
  }
}

function spawnCollected(command, args, { cwd, env, stdin, timeoutMs = TIMEOUT_MS }) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, {
      cwd,
      env,
      detached: true,
      stdio: [stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      rejectRun(err);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolveRun({ stdout, stderr, code, signal, timedOut });
    });
    if (stdin !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(stdin);
    }
  });
}

async function runClaudeCode(imagePath) {
  if (!(await commandExists("claude"))) {
    return { status: "skipped", reason: "CLI 'claude' not installed" };
  }
  const model = process.env.SPIKE_CLAUDE_MODEL || "sonnet";
  const imageBase64 = readFileSync(imagePath).toString("base64");
  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--json-schema", JSON.stringify(SCHEMA),
    "--model", model,
    "--tools", "",
    "--strict-mcp-config",
    "--safe-mode",
    "--disable-slash-commands",
    "--permission-mode", "dontAsk",
    "--permission-prompts", "none",
    "--no-session-persistence",
    "--system-prompt", SYSTEM_PROMPT,
  ];
  const stdin =
    JSON.stringify({
      type: "user",
      message: {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: imageBase64 } },
          { type: "text", text: USER_PROMPT },
        ],
      },
    }) + "\n";

  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION)$/.test(key)) delete env[key];
    else if (/^CLAUDE_CODE_(ENTRYPOINT|SESSION|CHILD|MESSAGING|TASK|EXECPATH|STARTER)/.test(key)) delete env[key];
  }

  const cwd = mkdtempSync(join(tmpdir(), "ps-bbox-claude-"));
  const started = Date.now();
  try {
    const res = await spawnCollected("claude", args, { cwd, env, stdin });
    const durationMs = Date.now() - started;
    const events = res.stdout
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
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
      .flatMap((e) => e.message?.content ?? [])
      .filter((c) => c.type === "tool_use")
      .map((c) => c.name);

    const rawStructured = result?.structured_output ?? null;
    const rawText = rawStructured ? JSON.stringify(rawStructured, null, 2) : result?.result ?? "";
    const parsed = parseElementsJson(rawStructured ?? rawText);

    if (res.timedOut || res.code !== 0 || !result || result.is_error || !parsed) {
      return {
        status: "error",
        reason: res.timedOut
          ? `Timed out after ${TIMEOUT_MS}ms`
          : result?.is_error
            ? String(result.result || "claude returned error")
            : `Exit ${res.code}: ${res.stderr.slice(0, 500)}`,
        model: init?.model ?? model,
        durationMs,
        toolCalls,
        usage: result?.usage ?? null,
        rawText,
        parsed,
      };
    }

    return {
      status: "ok",
      model: init?.model ?? model,
      durationMs,
      toolCalls,
      usage: result.usage ?? null,
      rawText,
      parsed,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function runCodex(imagePath) {
  if (!(await commandExists("codex"))) {
    return { status: "skipped", reason: "CLI 'codex' not installed" };
  }
  const model = process.env.SPIKE_CODEX_MODEL || "gpt-6.2-sol";
  const cwd = mkdtempSync(join(tmpdir(), "ps-bbox-codex-"));
  const started = Date.now();
  try {
    const { stdout: catalogRaw } = await execFileAsync("codex", ["debug", "models"], { cwd });
    const catalog = JSON.parse(catalogRaw);
    for (const m of catalog.models ?? []) {
      m.apply_patch_tool_type = null;
      m.shell_type = "disabled";
      m.tool_mode = "direct";
      m.multi_agent_version = null;
      m.experimental_supported_tools = [];
      m.supports_search_tool = false;
    }
    const catalogFile = join(cwd, "model-catalog.json");
    writeFileSync(catalogFile, JSON.stringify(catalog));

    const schemaFile = join(cwd, "schema.json");
    writeFileSync(schemaFile, JSON.stringify(SCHEMA));

    const systemFile = join(cwd, "system.md");
    writeFileSync(systemFile, SYSTEM_PROMPT);

    const imgCopy = join(cwd, "image_1.png");
    copyFileSync(imagePath, imgCopy);

    const lastMsgFile = join(cwd, "last-message.json");
    const args = [
      "exec",
      "--ignore-user-config",
      "--ephemeral",
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
      "--disable", "shell_tool",
      "--disable", "unified_exec",
      "--disable", "apps",
      "--disable", "plugins",
      "--disable", "multi_agent",
      "--disable", "multi_agent_v2",
      "--disable", "image_generation",
      "--disable", "view_image",
      "-c", 'web_search="disabled"',
      "-c", `model_catalog_json=${JSON.stringify(catalogFile)}`,
      "-c", `model_instructions_file=${JSON.stringify(systemFile)}`,
      "-m", model,
      "-i", imgCopy,
      "--output-schema", schemaFile,
      "--json",
      "--output-last-message", lastMsgFile,
      "-",
    ];

    const res = await spawnCollected("codex", args, { cwd, env: process.env, stdin: USER_PROMPT });
    const durationMs = Date.now() - started;
    const events = res.stdout
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
    const usage = events.findLast((e) => e.type === "turn.completed")?.usage ?? null;
    const toolCalls = events
      .filter((e) => e.type === "item.completed" && !["agent_message", "reasoning", "error"].includes(e.item?.type))
      .map((e) => e.item?.type);
    const errorEvents = events
      .filter((e) => e.type === "error" || e.type === "turn.failed" || e.item?.type === "error")
      .map((e) => e.message ?? e.error?.message ?? JSON.stringify(e));

    const rawText = existsSync(lastMsgFile) ? readFileSync(lastMsgFile, "utf8") : "";
    const parsed = parseElementsJson(rawText);

    if (res.timedOut || res.code !== 0 || !parsed) {
      return {
        status: "error",
        reason: res.timedOut
          ? `Timed out after ${TIMEOUT_MS}ms`
          : errorEvents[0] || `Exit ${res.code}: ${res.stderr.slice(0, 500)}`,
        model,
        durationMs,
        toolCalls,
        usage,
        rawText,
        parsed,
      };
    }

    return {
      status: "ok",
      model,
      durationMs,
      toolCalls,
      usage,
      rawText,
      parsed,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function runOpenCode(imagePath) {
  if (!(await commandExists("opencode"))) {
    return { status: "skipped", reason: "CLI 'opencode' not installed" };
  }
  const model = process.env.SPIKE_OPENCODE_MODEL || "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b";
  const cwd = mkdtempSync(join(tmpdir(), "ps-bbox-opencode-"));
  const started = Date.now();
  try {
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
    const message = `${SYSTEM_PROMPT}\n\n${USER_PROMPT}`;
    const args = ["run", "--standalone", "--archived", "--format", "json", "-m", model, "-f", imagePath];
    const res = await spawnCollected("opencode", args, { cwd, env, stdin: message });
    const durationMs = Date.now() - started;

    const events = res.stdout
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
    const text = events
      .filter((e) => e.type === "text")
      .map((e) => e.part?.text ?? "")
      .join("");
    const toolCalls = events
      .filter((e) => e.type === "tool_use" || e.type === "tool_call")
      .map((e) => e.part?.tool ?? e.part?.name ?? "unknown");
    const errors = events.filter((e) => e.type === "error").map((e) => e.error);
    const stepFinishes = events.filter((e) => e.type === "step_finish");
    const usage = stepFinishes.reduce(
      (acc, e) => {
        const t = e.part?.tokens;
        if (!t) return acc;
        acc.input += t.input ?? 0;
        acc.output += t.output ?? 0;
        acc.reasoning += t.reasoning ?? 0;
        return acc;
      },
      { input: 0, output: 0, reasoning: 0 },
    );

    const parsed = parseElementsJson(text);
    if (res.timedOut || res.code !== 0 || errors.length > 0 || !parsed) {
      return {
        status: "error",
        reason: res.timedOut
          ? `Timed out after ${TIMEOUT_MS}ms`
          : errors.length > 0
            ? JSON.stringify(errors[0])
            : !text.trim()
              ? `Exit ${res.code}, empty output: ${res.stderr.slice(0, 500)}`
              : "Failed to parse JSON elements from output",
        model,
        durationMs,
        toolCalls,
        usage: stepFinishes.length ? usage : null,
        rawText: text,
        parsed,
      };
    }

    return {
      status: "ok",
      model,
      durationMs,
      toolCalls,
      usage: stepFinishes.length ? usage : null,
      rawText: text,
      parsed,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function runAntigravity(imagePath) {
  if (!(await commandExists("agy"))) {
    return { status: "skipped", reason: "CLI 'agy' not installed" };
  }
  const model = process.env.SPIKE_AGY_MODEL || "gemini-4-hydrogen-low";
  const imageBase64 = readFileSync(imagePath).toString("base64");
  const cwd = mkdtempSync(join(tmpdir(), "ps-bbox-agy-"));
  const started = Date.now();

  try {
    const result = await new Promise((resolveRun, rejectRun) => {
      const proc = spawn("agy", ["acp", "--sandbox", "--include-default-customizations=false"], {
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let buffer = "";
      let stderr = "";
      let nextId = 1;
      let sessionId = null;
      let activeModel = model;
      let responseText = "";
      const toolCalls = [];
      let settled = false;
      const pending = new Map();

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        proc.kill("SIGKILL");
        rejectRun(new Error(`Timed out after ${TIMEOUT_MS}ms`));
      }, TIMEOUT_MS);

      function finish(err, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          proc.stdin.end();
        } catch {}
        proc.kill();
        if (err) rejectRun(err);
        else resolveRun(value);
      }

      function sendRequest(method, params) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { method, res, rej });
          proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
        });
      }

      proc.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });
      proc.on("error", (err) => finish(err));
      proc.on("close", (code) => {
        if (!settled) finish(new Error(`agy acp exited early (${code}): ${stderr.trim()}`));
      });

      proc.stdout.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let idx;
        while ((idx = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch (err) {
            finish(new Error(`Invalid JSON-RPC line: ${err.message}`));
            return;
          }
          if (msg.method && msg.id !== undefined) {
            if (msg.method === "session/request_permission") {
              toolCalls.push(msg.params?.toolCall?.title ?? "permission_request");
              proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { outcome: { outcome: "cancelled" } } }) + "\n");
            } else {
              proc.stdin.write(
                JSON.stringify({
                  jsonrpc: "2.0",
                  id: msg.id,
                  error: { code: -32601, message: `Unsupported client method: ${msg.method}` },
                }) + "\n",
              );
            }
            continue;
          }
          if (msg.method === "session/update") {
            const update = msg.params?.update;
            if (update?.sessionUpdate === "agent_message_chunk" && update.content?.type === "text") {
              responseText += update.content.text ?? "";
            } else if (update?.sessionUpdate === "tool_call") {
              toolCalls.push(update.title ?? "tool_call");
            }
            continue;
          }
          if (msg.id !== undefined && pending.has(msg.id)) {
            const entry = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) {
              entry.rej(new Error(`${entry.method} failed (${msg.error.code}): ${msg.error.message}`));
            } else {
              entry.res(msg.result);
            }
          }
        }
      });

      (async () => {
        const initRes = await sendRequest("initialize", {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: "prompt-studio-bbox-spike", version: "0.1.0" },
        });
        if (!initRes?.agentCapabilities?.promptCapabilities?.image) {
          throw new Error("agy acp does not advertise promptCapabilities.image");
        }
        const sessionRes = await sendRequest("session/new", { cwd, mcpServers: [] });
        sessionId = sessionRes.sessionId;
        activeModel = sessionRes.models?.currentModelId || activeModel;
        await sendRequest("session/set_mode", { sessionId, modeId: "plan" });
        await sendRequest("session/set_model", { sessionId, modelId: model });
        activeModel = model;
        const promptRes = await sendRequest("session/prompt", {
          sessionId,
          prompt: [
            { type: "image", mimeType: "image/png", data: imageBase64 },
            { type: "text", text: `${SYSTEM_PROMPT}\n\n${USER_PROMPT}` },
          ],
        });
        finish(null, {
          stopReason: promptRes.stopReason,
          usage: promptRes.usage ?? null,
          responseText,
          model: activeModel,
          toolCalls,
        });
      })().catch((err) => finish(err));
    });

    const durationMs = Date.now() - started;
    const parsed = parseElementsJson(result.responseText);
    return {
      status: parsed ? "ok" : "error",
      reason: parsed ? undefined : "Failed to parse JSON elements from output",
      model: result.model,
      durationMs,
      toolCalls: result.toolCalls,
      usage: result.usage,
      rawText: result.responseText,
      parsed,
    };
  } catch (err) {
    const durationMs = Date.now() - started;
    const message = err?.message ?? String(err);
    const isAuth = /authentication required|not signed in|login required/i.test(message);
    return {
      status: isAuth ? "skipped" : "error",
      reason: isAuth ? `Antigravity ACP not authenticated (${message})` : message,
      model,
      durationMs,
      toolCalls: [],
      usage: null,
      rawText: "",
      parsed: null,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function runOpenAiCompatible(imagePath) {
  const env = loadDotEnv();
  const baseURL = (env.PROMPT_STUDIO_API_BASE_URL ?? "").replace(/\/+$/, "");
  const model = env.PROMPT_STUDIO_API_MODEL;
  const key = env.PROMPT_STUDIO_API_KEY;
  if (!baseURL || !model || !key) {
    return {
      status: "skipped",
      reason: "PROMPT_STUDIO_API_BASE_URL / MODEL / KEY env vars not set",
    };
  }

  const imageBase64 = readFileSync(imagePath).toString("base64");
  const modes = {
    json_schema: { type: "json_schema", json_schema: { name: "bbox_elements", strict: true, schema: SCHEMA } },
    json_object: { type: "json_object" },
    prompt: null,
  };

  const started = Date.now();
  let lastReason = "";
  let lastRaw = "";
  let lastUsage = null;

  for (const [modeName, responseFormat] of Object.entries(modes)) {
    const body = {
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: USER_PROMPT },
            { type: "image_url", image_url: { url: `data:image/png;base64,${imageBase64}` } },
          ],
        },
      ],
    };
    if (responseFormat) body.response_format = responseFormat;
    try {
      const res = await fetch(`${baseURL}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      const content = json?.choices?.[0]?.message?.content;
      lastUsage = json?.usage ?? lastUsage;
      if (res.status !== 200 || typeof content !== "string") {
        lastReason = `${modeName}: HTTP ${res.status}`;
        lastRaw = text.slice(0, 500);
        continue;
      }
      lastRaw = content;
      const parsed = parseElementsJson(content);
      if (parsed) {
        return {
          status: "ok",
          model: json?.model ?? model,
          mode: modeName,
          durationMs: Date.now() - started,
          toolCalls: [],
          usage: json?.usage ?? null,
          rawText: content,
          parsed,
        };
      }
      lastReason = `${modeName}: invalid JSON elements`;
    } catch (err) {
      lastReason = `${modeName}: ${err?.message ?? String(err)}`;
    }
  }

  return {
    status: "error",
    reason: lastReason || "All response_format modes failed",
    model,
    durationMs: Date.now() - started,
    toolCalls: [],
    usage: lastUsage,
    rawText: lastRaw,
    parsed: null,
  };
}

const RUNNER_FN = {
  "claude-code": runClaudeCode,
  codex: runCodex,
  opencode: runOpenCode,
  antigravity: runAntigravity,
  "openai-compatible": runOpenAiCompatible,
};

function parseCliArgs(argv) {
  let runner = null;
  let image = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--runner" && argv[i + 1]) runner = argv[++i];
    else if (argv[i] === "--image" && argv[i + 1]) image = argv[++i];
    else if (!argv[i].startsWith("-")) {
      if (!runner) runner = argv[i];
      else if (!image) image = argv[i];
    }
  }
  return { runner, image };
}

const { runner: targetRunner, image: targetImage } = parseCliArgs(process.argv.slice(2));
const runnersToRun = targetRunner ? [targetRunner] : RUNNERS;
const imagesToRun = targetImage ? [targetImage] : IMAGES;

for (const r of runnersToRun) {
  if (!RUNNER_FN[r]) {
    console.error(`Unknown runner: ${r}. Valid: ${RUNNERS.join(", ")}`);
    process.exit(1);
  }
}
for (const img of imagesToRun) {
  if (!IMAGES.includes(img)) {
    console.error(`Unknown image: ${img}. Valid: ${IMAGES.join(", ")}`);
    process.exit(1);
  }
}

mkdirSync(outDir, { recursive: true });

// Run runners in parallel; within each runner, run images sequentially to avoid local CLI/rate contention.
await Promise.all(
  runnersToRun.map(async (runnerName) => {
    for (const imageName of imagesToRun) {
      const imagePath = join(fixturesDir, `${imageName}.png`);
      const outPath = join(outDir, `${runnerName}-${imageName}.json`);
      console.log(`[start] ${runnerName} / ${imageName}`);
      const res = await RUNNER_FN[runnerName](imagePath);
      const record = {
        runner: runnerName,
        image: imageName,
        timestamp: new Date().toISOString(),
        ...res,
      };
      writeFileSync(outPath, JSON.stringify(record, null, 2) + "\n", "utf8");
      const count = record.parsed?.elements?.length ?? 0;
      console.log(
        `[done]  ${runnerName} / ${imageName}: status=${record.status} count=${count} ms=${record.durationMs ?? "-"}` +
          (record.reason ? ` reason=${record.reason}` : ""),
      );
      // If a runner is skipped (missing CLI, missing env vars, unauthenticated), skip remaining images too after recording them.
      if (record.status === "skipped") {
        for (const restImg of imagesToRun.slice(imagesToRun.indexOf(imageName) + 1)) {
          const restOut = join(outDir, `${runnerName}-${restImg}.json`);
          writeFileSync(
            restOut,
            JSON.stringify({ runner: runnerName, image: restImg, timestamp: new Date().toISOString(), ...res }, null, 2) +
              "\n",
            "utf8",
          );
          console.log(`[skip]  ${runnerName} / ${restImg}: ${record.reason}`);
        }
        break;
      }
    }
  }),
);
