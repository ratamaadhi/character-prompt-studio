# OpenCode Runner Spike (`opencode v2.4.5`)

Result: **PASS**

## Command & Flags

Installed CLI: `/Users/tama/.opencode/bin/opencode` (`opencode v2.4.5`).

Exact invocation used by [`spike/opencode.mjs`](../opencode.mjs):

```sh
opencode run \
  --standalone \
  --archived \
  --format json \
  -m nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  -f /Users/tama/tamadev/prompt-studio/spike/fixture.png \
  -- "<prompt>"
```

Execution environment:
- `cwd`: fresh temporary directory (`mkdtempSync(join(tmpdir(), "ps-opencode-"))`), deleted in `finally` after completion.
- `stdio`: `["ignore", "pipe", "pipe"]`, `detached: true`, `180_000` ms timeout (`SIGKILL` sent to `-child.pid` on timeout).
- Environment variables:
  - `OPENCODE_DISABLE_PROJECT_CONFIG=1`
  - `OPENCODE_DISABLE_CLAUDE_CODE=1`
  - `OPENCODE_DISABLE_CLAUDE_CODE_PROMPT=1`
  - `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1`
  - `OPENCODE_CONFIG_CONTENT={"permissions":[{"action":"*","resource":"*","effect":"deny"}],"automations":false,"snapshots":false}`

## How Tools & Permissions Are Disabled

`opencode run --help` in v2.4.5 exposes **no** `--tools`, `--no-tools`, `--permission-mode`, or `--sandbox` CLI flag.

Instead, tools are disabled via configuration + server isolation:

1. **V2 `permissions` rule array (last-match-wins)**: OpenCode v2 uses an ordered `permissions` array (`[{ action, resource, effect }]`), not v1's `permission` object (`{"*": "deny"}`). Setting `{"action":"*","resource":"*","effect":"deny"}` in `OPENCODE_CONFIG_CONTENT` appends a universal deny rule after built-in agent `allow` rules (verified with `opencode --standalone debug agents`). Internally, `PermissionPolicy.isActionDenied` evaluates to `true` for every tool, so `Tool.snapshot` omits all tool definitions (`definitions: []`) from the model request and blocks tool execution.
2. **`--standalone` is required**: OpenCode v2 runs a background daemon (`opencode service status` reported `http://127.0.0.1:49374`). Without `--standalone`, `opencode run` delegates to the background daemon, which ignores the child process's `OPENCODE_CONFIG_CONTENT` and `OPENCODE_DISABLE_PROJECT_CONFIG`. `--standalone` starts a private in-process server that honors the isolated env vars.
3. **`--archived`**: Marks the created session archived so automated app runs do not clutter `opencode session list`.

## How the Image Is Passed

`-f <file>` (or `--file <file>`, repeatable up to 100 times) reads the file locally in `runNonInteractive`, detects its `image/*` MIME type, and attaches it natively as a `data:<mime>;base64,...` URI (10 MiB max per file; directories and special files are rejected; text files are inlined as `<file name="...">`). No Read tool is required.

## How Final Text & Token Usage Are Extracted

`--format json` emits NDJSON events (`{ type, timestamp, sessionID, ... }`):
- `step_start`: step initialization.
- `text`: incremental assistant text deltas in `event.part.text`. Concatenating `event.part.text` across all `type === "text"` events produces the final assistant text.
- `tool_use`: emitted if any tool is called (expected `[]`).
- `error`: error object (`event.error.type`, `event.error.message`, optional `status`) on failure (process exits non-zero).
- `step_finish`: emitted at step end with `event.part.reason`, `event.part.cost`, and `event.part.tokens` (`{ input, output, reasoning, cache: { read, write } }`).

## Spike Run Results

- **Model used**: `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` (vision input `["text", "image", "video"]`, `cost: 0`, authenticated via `Nvidia` in `opencode auth list`).
  - Also checked during discovery: `opencode/mimo-v2.6-flash-free` hit `429 provider.free-limit`; `opencode-go/gemini-4-argon` hit `401 provider.auth` (`api_key_expired`).
- **`check.mjs` result**: `PASS` (exit code `0`)
- **Output written**: [`spike/results/opencode.out`](./opencode.out)
- **Duration (`wallMs`)**: `7179` ms
- **Files left in temp dir**: `0`
- **Event sequence**: `["step_start", "text", "step_finish"]`
- **Tool calls**: `[]` (`0` calls)
- **Finish reason**: `["stop"]`
- **Token usage**:
  ```json
  {
    "input": 2373,
    "output": 93,
    "reasoning": 301,
    "cacheRead": 0,
    "cacheWrite": 0
  }
  ```

## PRD Comparison & Risks for the Real Adapter

- **PRD verification**: The PRD's planned flags (`opencode run -f <file>`, `--format json`, `-m provider/model`) all exist and work in `opencode v2.4.5`. However, the PRD's requirement for zero tools and a read-only sandbox requires extra flags/env not listed in the PRD table: `--standalone`, `--archived`, `OPENCODE_DISABLE_PROJECT_CONFIG=1`, `OPENCODE_DISABLE_CLAUDE_CODE=1`, and `OPENCODE_CONFIG_CONTENT` with V2 `permissions` deny rules.
- **No OS-level sandbox**: Unlike Codex (`--sandbox read-only`), OpenCode has no kernel/filesystem sandbox flag; read-only safety relies on denying all tools + an empty temp `cwd`. The adapter should fail if any `tool_use` event appears.
- **v1 vs v2 config sensitivity**: OpenCode v2.4.5 uses `permissions` (array) and `agents` (plural), ignoring v1's `permission` map. If a user runs OpenCode v1.x, `OPENCODE_CONFIG_CONTENT` with `permissions` could behave differently; check `opencode --version` at startup.
- **No `--json-schema` flag**: Models may emit markdown fences or extra text around JSON. The adapter needs robust JSON extraction + schema validation + 1× retry (as already planned in the PRD).
- **Session DB persistence**: Even with `--archived` and deleting the temp dir, OpenCode records sessions in `~/.local/share/opencode/opencode.db`. Consider `opencode session delete <sessionID>` after a run if strict local cleanup is desired.
- **Global config & `AGENTS.md`**: Leaving `OPENCODE_CONFIG_DIR` unset preserves user-configured custom providers (e.g., `9router`) and auth, but global `~/.config/opencode/AGENTS.md`, `instructions`, or `plugins` still load. Verify in the real adapter that user global instructions do not interfere with strict JSON responses.
- **Catalog vs usable models**: `opencode models` lists all known models regardless of expired keys or exhausted free quotas, so the PRD's vision self-test and structured surfacing of `error` events (`provider.auth`, `provider.free-limit`) are essential.
