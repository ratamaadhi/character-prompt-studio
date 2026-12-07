// Spike runner for Antigravity (`agy` CLI) via ACP (`agy acp`).
// Usage: node spike/antigravity.mjs [model]
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, "..");
const outDir = join(here, "results");
const outPath = join(outDir, "antigravity.out");
const checkPath = join(here, "check.mjs");

const model = process.argv[2] || process.env.AGY_MODEL || "gemini-4-hydrogen-low";
const TIMEOUT_MS = 180_000;

const imageBase64 = readFileSync(join(here, "fixture.png")).toString("base64");
const promptText = readFileSync(join(here, "prompt.txt"), "utf8").trim();

const workDir = mkdtempSync(join(tmpdir(), "prompt-studio-agy-"));
const startedAt = Date.now();

async function runAcp() {
  return new Promise((resolveRun, rejectRun) => {
    const proc = spawn(
      "agy",
      ["acp", "--sandbox", "--include-default-customizations=false"],
      { cwd: workDir, stdio: ["pipe", "pipe", "pipe"] },
    );

    let buffer = "";
    let stderr = "";
    let nextId = 1;
    let sessionId = null;
    let activeModel = model;
    let responseText = "";
    let toolCalls = 0;
    let settled = false;
    const pending = new Map();

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill("SIGKILL");
      rejectRun(new Error(`Timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);

    function finish(err, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.stdin.end();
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

    function sendResponse(id, result) {
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
    }

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    proc.on("error", (err) => finish(err));

    proc.on("close", (code) => {
      if (!settled) {
        finish(new Error(`agy acp exited early (${code}): ${stderr.trim()}`));
      }
    });

    proc.stdout.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let newlineIdx;
      while ((newlineIdx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (!line) continue;

        let msg;
        try {
          msg = JSON.parse(line);
        } catch (err) {
          finish(new Error(`Invalid JSON-RPC line from agy acp: ${err.message}\n${line}`));
          return;
        }

        // Server-initiated request (e.g. session/request_permission)
        if (msg.method && msg.id !== undefined) {
          if (msg.method === "session/request_permission") {
            toolCalls++;
            sendResponse(msg.id, { outcome: { outcome: "cancelled" } });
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

        // Notification
        if (msg.method === "session/update") {
          const update = msg.params?.update;
          if (update?.sessionUpdate === "agent_message_chunk" && update.content?.type === "text") {
            responseText += update.content.text ?? "";
          } else if (update?.sessionUpdate === "tool_call") {
            toolCalls++;
          }
          continue;
        }

        // Response to client request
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
        clientInfo: { name: "prompt-studio-spike", version: "0.1.0" },
      });

      if (!initRes?.agentCapabilities?.promptCapabilities?.image) {
        throw new Error("agy acp does not advertise promptCapabilities.image");
      }

      const sessionRes = await sendRequest("session/new", {
        cwd: workDir,
        mcpServers: [],
      });
      sessionId = sessionRes.sessionId;
      activeModel = sessionRes.models?.currentModelId || activeModel;

      await sendRequest("session/set_mode", { sessionId, modeId: "plan" });
      await sendRequest("session/set_model", { sessionId, modelId: model });
      activeModel = model;

      const promptRes = await sendRequest("session/prompt", {
        sessionId,
        prompt: [
          { type: "image", mimeType: "image/png", data: imageBase64 },
          { type: "text", text: promptText },
        ],
      });

      finish(null, {
        stopReason: promptRes.stopReason,
        usage: promptRes.usage ?? null,
        responseText,
        model: activeModel,
        toolCalls,
        stderr: stderr.trim(),
      });
    })().catch((err) => finish(err));
  });
}

try {
  const result = await runAcp();
  const durationMs = Date.now() - startedAt;

  mkdirSync(outDir, { recursive: true });
  writeFileSync(outPath, result.responseText, "utf8");

  console.log(`model: ${result.model}`);
  console.log(`duration_ms: ${durationMs}`);
  console.log(`stop_reason: ${result.stopReason}`);
  console.log(`tool_calls: ${result.toolCalls}`);
  console.log(`usage: ${JSON.stringify(result.usage)}`);
  console.log(`wrote: ${outPath}`);

  const check = spawnSync("node", [checkPath, outPath], {
    cwd: rootDir,
    encoding: "utf8",
  });
  process.stdout.write(check.stdout);
  process.stderr.write(check.stderr);
  process.exitCode = check.status ?? 1;
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
