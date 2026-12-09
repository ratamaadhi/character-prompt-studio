#!/usr/bin/env node
import { appendFileSync, existsSync, writeFileSync, readFileSync } from "node:fs";

const stdin = readFileSync(0, "utf8");
const mode = process.env.FAKE_OPENCODE_MODE ?? "success";

if (process.env.FAKE_OPENCODE_RECORD_FILE) {
  const opencodeEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.startsWith("OPENCODE_")),
  );
  appendFileSync(
    process.env.FAKE_OPENCODE_RECORD_FILE,
    JSON.stringify({
      argv: process.argv.slice(2),
      stdin,
      cwd: process.cwd(),
      env: opencodeEnv,
    }) + "\n",
  );
}

const emit = (event) => {
  process.stdout.write(JSON.stringify(event) + "\n");
};

const sessionID = "ses_fake_opencode_01";

if (mode === "hang") {
  emit({
    type: "step_start",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_1", type: "step-start" },
  });
  setInterval(() => {}, 10_000);
} else if (mode === "tool_call") {
  emit({
    type: "step_start",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_1", type: "step-start" },
  });
  emit({
    type: "tool_use",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_2", type: "tool", tool: "read", state: { status: "completed" } },
  });
  emit({
    type: "text",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_3", type: "text", text: '{"color":"red","count":1}' },
  });
  emit({
    type: "step_finish",
    timestamp: Date.now(),
    sessionID,
    part: {
      id: "prt_4",
      type: "step-finish",
      reason: "stop",
      cost: 0,
      tokens: { input: 100, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
    },
  });
  process.exit(0);
} else if (mode === "error" || mode === "error_auth") {
  emit({
    type: "step_start",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_1", type: "step-start" },
  });
  if (mode === "error_auth") {
    emit({
      type: "error",
      timestamp: Date.now(),
      sessionID,
      error: { type: "provider.auth", message: "api_key_expired", status: 401 },
    });
    process.stderr.write("Authentication error: api_key_expired\n");
  } else {
    emit({
      type: "error",
      timestamp: Date.now(),
      sessionID,
      error: { type: "provider.server", message: "Upstream model overloaded", status: 503 },
    });
    process.stderr.write("Upstream model overloaded\n");
  }
  process.exit(1);
} else if (mode === "nonzero") {
  process.stderr.write("fatal: unexpected crash\n");
  process.exit(2);
} else {
  let fullText = process.env.FAKE_OPENCODE_TEXT ?? '{"color":"blue","count":3}';
  if (process.env.FAKE_OPENCODE_RETRY_MARKER) {
    const marker = process.env.FAKE_OPENCODE_RETRY_MARKER;
    if (!existsSync(marker)) {
      writeFileSync(marker, "1");
      fullText = '{"color":"blue"}';
    } else {
      fullText = '{"color":"blue","count":3}';
    }
  }
  const mid = Math.max(1, Math.floor(fullText.length / 2));
  const part1 = fullText.slice(0, mid);
  const part2 = fullText.slice(mid);

  emit({
    type: "step_start",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_1", type: "step-start" },
  });
  emit({
    type: "text",
    timestamp: Date.now(),
    sessionID,
    part: { id: "prt_2", type: "text", text: part1 },
  });
  if (part2) {
    emit({
      type: "text",
      timestamp: Date.now(),
      sessionID,
      part: { id: "prt_2", type: "text", text: part2 },
    });
  }
  emit({
    type: "step_finish",
    timestamp: Date.now(),
    sessionID,
    part: {
      id: "prt_3",
      type: "step-finish",
      reason: "stop",
      cost: 0,
      tokens: { input: 1200, output: 45, reasoning: 80, cache: { read: 10, write: 5 } },
    },
  });
  process.exit(0);
}
