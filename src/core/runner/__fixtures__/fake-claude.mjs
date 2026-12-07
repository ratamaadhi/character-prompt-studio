#!/usr/bin/env node
// Fake `claude` CLI. FAKE_RECORD: file to write argv/stdin/env to. FAKE_SCENARIO: what to replay.
// Event shapes follow spike/results/claude-code.md and a captured not-logged-in run.
import { readFileSync, writeFileSync } from "node:fs";

const scenario = process.env.FAKE_SCENARIO ?? "success";
const stdin = readFileSync(0, "utf8");
writeFileSync(
  process.env.FAKE_RECORD,
  JSON.stringify({ argv: process.argv.slice(2), stdin, cwd: process.cwd(), pid: process.pid, claudeCode: process.env.CLAUDECODE ?? null }),
);

const emit = (event) => process.stdout.write(JSON.stringify(event) + "\n");
const init = (tools) => emit({ type: "system", subtype: "init", model: "claude-haiku-5-5", tools, mcp_servers: [] });
const assistant = (extra, message = {}) =>
  emit({ type: "assistant", message: { model: "claude-haiku-5-5", content: [], ...message }, ...extra });
const result = (fields) =>
  emit({ type: "result", subtype: "success", is_error: false, num_turns: 2, stop_reason: "tool_use", ...fields });
const noTokens = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

init(scenario === "tools" ? ["Bash", "StructuredOutput"] : ["StructuredOutput"]);

switch (scenario) {
  case "success":
    assistant({});
    result({
      result: '{"color":"blue"}',
      structured_output: { color: "blue" },
      usage: {
        input_tokens: 2,
        cache_creation_input_tokens: 1728,
        cache_read_input_tokens: 10,
        output_tokens: 171,
        output_tokens_details: { thinking_tokens: 0 },
      },
    });
    break;
  case "api-error":
    result({ is_error: true, api_error_status: 404, result: "There's an issue with the selected model (nope).", usage: noTokens });
    process.exitCode = 1;
    break;
  case "error-exit-zero":
    result({ is_error: true, api_error_status: 529, result: "API Error: Overloaded", usage: noTokens });
    break;
  case "auth":
    assistant({ error: "authentication_failed" }, { model: "<synthetic>", stop_reason: "stop_sequence" });
    result({ is_error: true, api_error: "no_credential", result: "Not logged in · Please run /login", usage: noTokens });
    process.exitCode = 1;
    break;
  case "crash":
    process.stderr.write("fatal: boom token sk-ant-abcdefghijklmnop\n");
    process.exitCode = 2;
    break;
  case "refusal":
    assistant({});
    result({ stop_reason: "end_turn", result: "I can't help with describing this image.", usage: noTokens });
    break;
  case "tools":
  case "hang":
    setInterval(() => {}, 1000);
    break;
}
