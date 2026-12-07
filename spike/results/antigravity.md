# Antigravity (`agy`) Spike Results

Tested CLI: `/Users/tama/.local/bin/agy` version `1.5.25` (macOS arm64).

## Summary

- **Does `agy` accept images without tools?** **Yes — via `agy acp` (ACP JSON-RPC over stdio), NOT via `agy -p` / `--input-format stream-json`.**
- **Print mode (`agy -p` / `--input-format stream-json`)**: Does **not** support inline image blocks (`text` is the only supported content block type), and has no file/image attachment flag (`-f`, `--image`, `--attach` do not exist; `-i` is `--prompt-interactive`). `@path` mentions in `agy -p` only pass the file path as text so the model must invoke the `read_file` tool (which violates the no-tools requirement).
- **Working no-tools invocation**: `agy acp --sandbox --include-default-customizations=false` running in a fresh temp directory (without copying the image into `cwd`), sending an ACP `image` content block (`{ type: "image", mimeType: "image/png", data: "<base64>" }`) in `session/prompt`.
- **`check.mjs` result**: `PASS` (0 tool calls, valid JSON, accurate image description).

---

## Flag Verification (`agy --help` and `agy help acp`)

| PRD expectation | Actual `agy` 1.5.25 behavior |
|---|---|
| `agy -p --input-format stream-json` | **Invalid flag pairing.** `-p` / `--print` / `--prompt` takes a string prompt value (`-p='your prompt'`), unlike Claude Code where `-p` is boolean. Passing `-p --input-format ...` exits `2` (`Error: -p took "--input-format" as its prompt`). Stream input mode omits `-p`: `agy --input-format stream-json --output-format stream-json`. |
| Base64 image block in `stream-json` stdin | **Not supported.** `--input-format stream-json` rejects any `content` block whose `type` is not `"text"` (`exit=1`, `"stream input content block type ... is not supported (only \"text\")"`). |
| `--json-schema` | Works in `-p` and `--input-format stream-json` (populates `result.structured_output`, running an extra internal turn if needed). **Not available** in `agy acp --help`. |
| `--model` | Works in `-p` / `stream-json` (accepts slugs from `agy models`, e.g. `gemini-4-hydrogen-low`). In `agy acp`, model selection is done via JSON-RPC `session/set_model` (`modelId`). |
| No-tools / read-only enforcement | No `--tools ""` or `--disallowedTools` flag in `agy --help`. In `-p` mode, `--settings` can set `toolPermission: "strict"` and `permissions.deny`. In `agy acp`, `session/set_mode` (`plan`), `--sandbox`, and denying all `session/request_permission` callbacks prevent tool execution (note: `agy acp --help` does not expose `--settings`). |
| Image attachment flags | None (`agy --help` has no `--image`, `-f`, `--file`, or `--attach`). |

---

## Invocations Tried & Outcomes

All runs executed from fresh `mkdtempSync` temp directories deleted afterwards.

### 1. PRD planned invocation (`-p` + `--input-format stream-json` + Anthropic `image` block)
- **Command**: `agy -p --input-format stream-json --output-format stream-json --json-schema <schema> --model gemini-4-hydrogen-low`
- **Outcome**: **FAIL (exit 2, 0 tokens)**
- **Stderr**: `Error: -p took "--input-format" as its prompt, so the intended prompt was left as an argument and ignored.`

### 2. `stream-json` without `-p` (`--input-format stream-json --output-format stream-json`)
Tried three image block shapes on `stdin`:
1. OpenAI `{"type":"image_url","image_url":{"url":"data:image/png;base64,..."}}`: **FAIL (exit 1, 0s, 0 tokens)** — `stream input content block type "image_url" is not supported (only "text")`.
2. Anthropic `{"type":"image","source":{"type":"base64","media_type":"image/png","data":"..."}}` (with `--settings` strict + deny rules): **FAIL (exit 1, 0s, 0 tokens)** — `stream input content block type "image" is not supported (only "text")`.
3. Note: With `-p` + `inlineData`, failed earlier at CLI parsing (same `-p` argument error as #1). Official docs (`https://antigravity.google/docs/cli/headless.md`) explicitly confirm: *"`text` is the only supported block type."*

### 3. `agy -p` with `@fixture.png` in prompt + tools denied (`--settings`)
- **Command**: `agy -p "Look at @fixture.png . ..." --output-format stream-json --json-schema <schema> --model gemini-4-hydrogen-low --settings '{"toolPermission":"strict","permissions":{"deny":["read_file(*)","write_file(*)","command(*)","read_url(*)","execute_url(*)","download_url(*)","mcp(*)"]}}'` (with `fixture.png` copied into temp `cwd`)
- **Outcome**: **FAIL (`check.mjs` FAIL)** — `exit=0`, `duration_seconds=7.43`, `num_turns=2`, `tool_calls=0`.
- **Response**: `"No image was attached to your message, and because tool use is disabled, I cannot read fixture.png from disk to inspect its contents."` Structured output had `background_color: "unknown"`, `shapes: []`.
- **Tokens**: `input_tokens: 18947`, `output_tokens: 372`, `thinking_tokens: 288`, `cache_read_tokens: 14567`, `total_tokens: 19319`.
- **Conclusion**: `@fixture.png` does **not** attach the image inline; it only names a path.

### 4. `agy -p` with `@fixture.png` in prompt + `read_file(*)` allowed
- **Command**: `agy -p "Look at @fixture.png . ..." --output-format stream-json --json-schema <schema> --model gemini-4-hydrogen-low --settings '{"agentMode":"auto","permissions":{"allow":["read_file(*)"],"deny":["write_file(*)","command(*)","read_url(*)","execute_url(*)","download_url(*)","mcp(*)"]}}'` (with `fixture.png` copied into temp `cwd`)
- **Outcome**: Agent succeeded **only by invoking a tool** (`step_type: "tool"`, `tool_name: "read_file"`, `parameters: {"Path": ".../fixture.png"}`).
- **Duration / Tokens**: `duration_seconds=9.24`, `input_tokens: 20608`, `output_tokens: 285`, `thinking_tokens: 139`, `cache_read_tokens: 15253`, `total_tokens: 20893`.
- **Conclusion**: Violates PRD's no-tools requirement; noted separately per spike instructions.

### 5. `agy acp` (ACP JSON-RPC over stdio) — Default model (`gemini-4-hydrogen-high`)
- **Command**: `agy acp` in empty temp dir (no `fixture.png` on disk)
- **JSON-RPC sequence**: `initialize` (`protocolVersion: 1`) -> `session/new` (`cwd`, `mcpServers: []`) -> `session/prompt` (`[{ type: "image", mimeType: "image/png", data: base64 }, { type: "text", text: prompt }]`).
- **Outcome**: **PASS** (`stopReason: "end_turn"`, `tool_calls: 0`, valid JSON matching schema with blue background, red circle left, yellow square right).
- **Tokens**: `inputTokens: 17741`, `outputTokens: 250`, `thoughtTokens: 180`, `cachedReadTokens: 0`, `cachedWriteTokens: 0`, `totalTokens: 17991`.

### 6. `agy acp` (Final working command in `spike/antigravity.mjs`)
- **Command**: `agy acp --sandbox --include-default-customizations=false` in empty temp dir (deleted afterwards; `fixture.png` not copied into `cwd`).
- **JSON-RPC sequence**:
  1. `initialize` (`protocolVersion: 1`) -> verified `agentCapabilities.promptCapabilities.image === true`.
  2. `session/new` (`cwd`, `mcpServers: []`).
  3. `session/set_mode` (`modeId: "plan"`).
  4. `session/set_model` (`modelId: "gemini-4-hydrogen-low"`).
  5. `session/prompt` with `[{ type: "image", mimeType: "image/png", data: base64 }, { type: "text", text: prompt }]`.
  - Any `session/request_permission` server request is rejected with `{ outcome: { outcome: "cancelled" } }`.
- **How image is passed**: Native ACP `image` content block (`type: "image"`, `mimeType: "image/png"`, base64 `data`) inside `session/prompt`.
- **How JSON is enforced**: Prompt instructions + app-side extraction/validation (ACP does not accept `--json-schema`).
- **`check.mjs` output**: `PASS` (on [antigravity.out](./antigravity.out)).
- **Model used**: `gemini-4-hydrogen-low`.
- **Duration**: `6057 ms` (~6.06 s).
- **Tool calls**: `0`.
- **Token usage**: `{"inputTokens":19250,"outputTokens":226,"cachedReadTokens":0,"cachedWriteTokens":0,"thoughtTokens":118,"totalTokens":19476}`.

---

## Contradictions with PRD & DECISIONS.md

1. **PRD Runner Table (`agy -p --input-format stream-json` + `--json-schema`) does not work for images**:
   - `agy -p` does not take `--input-format` (it treats `--input-format` as the prompt string).
   - `agy --input-format stream-json` only accepts `type: "text"` blocks and rejects image blocks with exit code `1`.
   - `agy -p` can only inspect an image file if `read_file` tool execution is permitted.
2. **DECISIONS.md D4 ("ACP dievaluasi nanti")**:
   - For Antigravity, ACP (`agy acp`) is the **only** way to pass images inline without giving the agent filesystem tools (`promptCapabilities.image: true`). Supporting Antigravity cleanly without tools requires using `agy acp` now rather than print mode.
3. **Structured JSON enforcement**:
   - `agy acp` has no `--json-schema` flag. Like OpenCode and OpenAI `json_object` fallback in the PRD, the adapter must enforce JSON via prompt instructions + app-side schema validation + 1x retry (and/or `_meta.antigravity.systemPrompt.append` advertised by `agy acp` `initialize`).

## Risks for the Real Adapter

1. **No `--json-schema` in `agy acp`**: Models may occasionally wrap JSON in markdown fences or add prose, or drift from complex nested schemas (e.g. Prompt Studio's 7-slot Composer schema). Mitigation: strict prompt instructions, JSON object extraction + Zod/Ajv validation, and 1x retry in the same ACP session (or fresh turn).
2. **Tool declarations still present in ACP**: Even in `plan` mode, the model still has tool schemas in context; if a user's global `~/.gemini/antigravity-cli/settings.json` has `permissions.allow` rules (e.g. `read_file(*)`), `agy acp` might auto-execute allowed read tools without sending `session/request_permission`. Mitigation: run in an empty temp `cwd`, do not place user files on disk inside `cwd`, set `modeId: "plan"`, pass `--sandbox --include-default-customizations=false`, and cancel any `session/request_permission` requests (and treat any `tool_call` update as a warning/failure if strict no-tools is desired). Note also that `agy acp` does not accept `--settings`, so global `~/.gemini/antigravity-cli/settings.json` cannot be overridden per-invocation via CLI flag (unlike `agy -p --settings`), and overriding `--app-data-dir` would hide cached OAuth credentials.
3. **Model listing / discovery**: `session/new` returns `models.availableModels` (e.g. `gemini-4-hydrogen-high|xhigh|medium|low`), which matches `agy models`. Note that `agy acp` emits both `agent_message_chunk` and potentially `agent_thought_chunk` updates — the adapter must only concatenate `agent_message_chunk` text.
4. **Authentication & timeout**: `agy acp` relies on cached credentials from an interactive `agy` login (or `agy acp --login`). If unauthenticated, `session/new` or `session/prompt` will fail with an auth error. Process lifecycle must enforce the 180s timeout, close `stdin`, and kill the child process cleanly (as `agy acp` is a persistent JSON-RPC server that otherwise stays open waiting for more requests).
