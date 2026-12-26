#!/usr/bin/env node
// Fake `codex` CLI (`--version`, `login status`, `debug models`, `app-server` and `exec`). FAKE_PLAN: the
// ChatGPT plan ("none" = app-server fails). FAKE_RECORD: file to write
// argv/stdin to. FAKE_SCENARIO: what to replay. Event shapes follow spike/results/codex.md,
// spike/results/codex-imagegen.md and captured runs. Image scenarios write to $CODEX_HOME/generated_images.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const scenario = process.env.FAKE_SCENARIO ?? "success";
const argv = process.argv.slice(2);

if (argv[0] === "--version") {
  process.stdout.write(`codex-cli ${process.env.FAKE_VERSION ?? "0.175.0"}\n`);
  process.exit(0);
}
if (argv[0] === "login") {
  if (process.env.FAKE_RECORD) writeFileSync(process.env.FAKE_RECORD, JSON.stringify({ argv, codexHome: process.env.CODEX_HOME }));
  process.stderr.write(`${process.env.FAKE_LOGIN ?? "Logged in using ChatGPT"}\n`);
  process.exit(process.env.FAKE_LOGIN?.startsWith("Not") ? 1 : 0);
}

if (argv[0] === "debug") {
  if (scenario === "no-catalog") {
    process.stderr.write("error: unrecognized subcommand 'debug'\n");
    process.exit(2);
  }
  const model = {
    slug: "gpt-test",
    display_name: "GPT Test",
    visibility: "list",
    input_modalities: ["text", "image"],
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

if (argv[0] === "app-server") {
  const planType = process.env.FAKE_PLAN ?? "plus";
  if (planType === "none") process.exit(1);
  const answers = {
    initialize: {},
    // Like a login whose usage cannot be read, so the plan stored with the login counts.
    "account/rateLimits/read": process.env.FAKE_LIVE_PLAN ? { rateLimits: { planType: process.env.FAKE_LIVE_PLAN } } : undefined,
    "account/read": { account: { type: "chatgpt", email: null, planType } },
  };
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method } = JSON.parse(line);
    process.stdout.write(JSON.stringify(answers[method] ? { id, result: answers[method] } : { id, error: { message: "failed" } }) + "\n");
  }
  process.exit(0);
}

const stdin = readFileSync(0, "utf8");
writeFileSync(process.env.FAKE_RECORD, JSON.stringify({ argv, stdin, cwd: process.cwd(), pid: process.pid, codexHome: process.env.CODEX_HOME }));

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

const generated = (count) => {
  const dir = join(process.env.CODEX_HOME, "generated_images", "t1");
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < count; i++) writeFileSync(join(dir, `call_${i}.png`), `png-${i}`);
};

// codex-cli 0.178 reports a tool that runs as a tool_call item.
const toolCall = (tool) => item({ type: "tool_call", tool });

switch (scenario) {
  case "image":
    toolCall("image_generation");
    generated(1);
    item({ type: "agent_message", text: '{"status":"generated","reason":null}' });
    completed();
    break;
  case "image-two":
    generated(2);
    item({ type: "agent_message", text: '{"status":"generated","reason":null}' });
    completed();
    break;
  case "image-failed":
    item({ type: "agent_message", text: '{"status":"failed","reason":"image generation failed: usage limit reached"}' });
    completed();
    break;
  case "image-hang":
    generated(1);
    setInterval(() => {}, 1000);
    break;
  case "image-none":
    item({ type: "agent_message", text: '{"status":"generated","reason":null}' });
    completed();
    break;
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
  case "image-call":
  case "other-call":
    toolCall(scenario === "image-call" ? "image_generation" : "web_search");
    setInterval(() => {}, 1000);
    break;
  case "hang":
    setInterval(() => {}, 1000);
    break;
}
