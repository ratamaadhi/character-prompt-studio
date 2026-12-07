#!/usr/bin/env node
// Fake `codex` CLI (`debug models` and `exec`). FAKE_RECORD: file to write argv/stdin to.
// FAKE_SCENARIO: what to replay. Event shapes follow spike/results/codex.md and captured runs.
import { readFileSync, writeFileSync } from "node:fs";

const scenario = process.env.FAKE_SCENARIO ?? "success";
const argv = process.argv.slice(2);

if (argv[0] === "debug") {
  if (scenario === "no-catalog") {
    process.stderr.write("error: unrecognized subcommand 'debug'\n");
    process.exit(2);
  }
  const model = {
    slug: "gpt-test",
    display_name: "GPT Test",
    apply_patch_tool_type: "freeform",
    shell_type: "unified_exec",
    tool_mode: "code_mode_only",
    multi_agent_version: "v2",
    experimental_supported_tools: ["clock"],
    supports_search_tool: true,
  };
  process.stdout.write(JSON.stringify({ models: [model] }));
  process.exit(0);
}

const stdin = readFileSync(0, "utf8");
writeFileSync(process.env.FAKE_RECORD, JSON.stringify({ argv, stdin, cwd: process.cwd(), pid: process.pid }));

const emit = (event) => process.stdout.write(JSON.stringify(event) + "\n");
const item = (fields) => emit({ type: "item.completed", item: { id: "item_0", ...fields } });
const completed = () =>
  emit({
    type: "turn.completed",
    usage: { input_tokens: 17134, cached_input_tokens: 100, cache_write_input_tokens: 0, output_tokens: 60, reasoning_output_tokens: 5 },
  });
const fail = (message) => {
  emit({ type: "error", message });
  emit({ type: "turn.failed", error: { message } });
  process.exitCode = 1;
};

emit({ type: "thread.started", thread_id: "t1" });
emit({ type: "turn.started" });

switch (scenario) {
  case "success":
    // Non-fatal error items occur in successful runs.
    item({ type: "error", message: "Falling back from WebSockets to HTTPS transport." });
    item({ type: "agent_message", text: '{"color":"blue"}' });
    completed();
    break;
  case "api-error":
    fail("The 'nope' model is not supported when using Codex with a ChatGPT account.");
    break;
  case "auth":
    fail("unexpected status 401 Unauthorized: Missing bearer or basic authentication in header");
    break;
  case "crash":
    process.stderr.write("thread panicked: boom Bearer abc.def.ghi\n");
    process.exitCode = 101;
    break;
  case "refusal":
    completed();
    break;
  case "policy":
    fail("This content was flagged for possible violation of our usage policy.");
    break;
  case "truncated":
    item({ type: "agent_message", text: '{"color":"blue"}' });
    break;
  case "tool":
    emit({ type: "item.started", item: { id: "item_0", type: "file_change" } });
    setInterval(() => {}, 1000);
    break;
  case "hang":
    setInterval(() => {}, 1000);
    break;
}
