#!/usr/bin/env node
import { appendFileSync, writeFileSync } from "node:fs";

const mode = process.env.FAKE_AGY_MODE || "success";
const recordFile = process.env.FAKE_AGY_RECORD_FILE;
const pidFile = process.env.FAKE_AGY_PID_FILE;
const responseText = process.env.FAKE_AGY_RESPONSE ?? '{"ok":true}';
const defaultModel = process.env.FAKE_AGY_DEFAULT_MODEL || "gemini-4-hydrogen-high";
const stopReason = process.env.FAKE_AGY_STOP_REASON || "end_turn";
const errorStage = process.env.FAKE_AGY_ERROR_STAGE || "session/prompt";
const errorCode = Number(process.env.FAKE_AGY_ERROR_CODE ?? -32000);
const errorMessage = process.env.FAKE_AGY_ERROR_MESSAGE || "Simulated ACP error";
const crashStage = process.env.FAKE_AGY_CRASH_STAGE || "session/prompt";
const crashStderr = process.env.FAKE_AGY_STDERR || "fake agy crashed";

if (pidFile) {
  writeFileSync(pidFile, String(process.pid), "utf8");
}

function record(entry) {
  if (!recordFile) return;
  appendFileSync(recordFile, JSON.stringify(entry) + "\n", "utf8");
}

record({ type: "startup", argv: process.argv.slice(2), cwd: process.cwd(), mode });

if (mode === "crash" && crashStage === "startup") {
  process.stderr.write(crashStderr + "\n");
  process.exit(1);
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

let currentModel = defaultModel;
let awaitingPermissionResolve = null;
let buffer = "";

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    handleMessage(JSON.parse(line));
  }
});

async function handleMessage(msg) {
  // Response to server-initiated request (e.g. session/request_permission)
  if (msg.id !== undefined && !msg.method) {
    record({ type: "client_response", id: msg.id, result: msg.result, error: msg.error });
    if (msg.id === 9001 && awaitingPermissionResolve) {
      const res = awaitingPermissionResolve;
      awaitingPermissionResolve = null;
      res(msg);
    }
    return;
  }

  record({ type: "request", id: msg.id, method: msg.method, params: msg.params });

  if (mode === "jsonrpc-error" && msg.method === errorStage) {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      error: { code: errorCode, message: errorMessage },
    });
    return;
  }

  if (mode === "crash" && msg.method === crashStage) {
    process.stderr.write(crashStderr + "\n");
    process.exit(2);
  }

  switch (msg.method) {
    case "initialize": {
      send({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: 1,
          agentCapabilities: {
            promptCapabilities: { image: true, audio: false, embeddedContext: true },
          },
          agentInfo: { name: "Fake Antigravity ACP Server", version: "0.1.0" },
        },
      });
      break;
    }

    case "session/new": {
      send({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          sessionId: "fake-session-1",
          models: {
            currentModelId: currentModel,
            availableModels: [
              { modelId: "gemini-4-hydrogen-high", name: "Gemini 4 Hydrogen (High)" },
              { modelId: "gemini-4-hydrogen-low", name: "Gemini 4 Hydrogen (Low)" },
            ],
          },
          modes: { currentModeId: "default" },
        },
      });
      break;
    }

    case "session/set_mode": {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
      break;
    }

    case "session/set_model": {
      currentModel = msg.params?.modelId || currentModel;
      send({ jsonrpc: "2.0", id: msg.id, result: { modelId: currentModel } });
      break;
    }

    case "session/prompt": {
      if (mode === "hang") {
        // Intentionally never respond so tests can exercise abort/timeout cleanup.
        return;
      }

      if (mode === "tool-call") {
        send({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: msg.params?.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-1",
              title: "read_file",
              status: "in_progress",
            },
          },
        });
        return;
      }

      if (mode === "permission-request") {
        const permPromise = new Promise((resolve) => {
          awaitingPermissionResolve = resolve;
        });
        send({
          jsonrpc: "2.0",
          id: 9001,
          method: "session/request_permission",
          params: {
            sessionId: msg.params?.sessionId,
            toolCall: { toolCallId: "tc-perm-1", title: "read_file", kind: "read" },
            options: [
              { optionId: "allow", name: "Allow" },
              { optionId: "cancel", name: "Cancel" },
            ],
          },
        });
        const clientReply = await permPromise;
        if (clientReply?.result?.outcome?.outcome !== "cancelled") {
          send({
            jsonrpc: "2.0",
            id: msg.id,
            error: { code: -32001, message: "Expected permission to be cancelled" },
          });
          return;
        }
      }

      // Emit a thought chunk (must be ignored) and two message chunks (must be concatenated).
      send({
        jsonrpc: "2.0",
        method: "session/update",
        params: {
          sessionId: msg.params?.sessionId,
          update: {
            sessionUpdate: "agent_thought_chunk",
            content: { type: "text", text: "THOUGHT_MUST_BE_IGNORED" },
          },
        },
      });

      const splitAt = Math.floor(responseText.length / 2);
      const chunks = [responseText.slice(0, splitAt), responseText.slice(splitAt)];
      for (const text of chunks) {
        if (!text) continue;
        send({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: msg.params?.sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text },
            },
          },
        });
      }

      send({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          stopReason,
          usage: {
            inputTokens: 120,
            outputTokens: 30,
            thoughtTokens: 12,
            cachedReadTokens: 40,
            cachedWriteTokens: 0,
            totalTokens: 150,
          },
        },
      });
      break;
    }

    default: {
      send({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32601, message: `Method not found: ${msg.method}` },
      });
    }
  }
}

// Keep process alive like a real ACP stdio server until killed or stdin closes.
process.stdin.resume();
