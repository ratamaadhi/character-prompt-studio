# Codex runner spike

**Image and schema result: PASS.** Full PRD tool isolation: **not proven**.

- Installed CLI: `codex-cli 0.174.0`. Its `codex exec --help` confirms `-i` / `--image`, `--output-schema`, and `-m` / `--model` exactly as planned in the PRD.
- Model: `gpt-6.1-terra` (the installed environment's configured model; other installations must select an available vision-capable model).
- Duration: 6.052 seconds; exit 0; timeout 180 seconds.
- Usage from the `turn.completed` JSONL event: 17,134 input tokens, 0 cached input tokens, 0 cache-write input tokens, 60 output tokens, 0 reasoning output tokens. Usage availability and fields may vary.
- `node spike/check.mjs spike/results/codex.out`: `PASS`.

The script used `spawn` with a fresh temporary working directory and stdin containing the contents of `spike/prompt.txt`. This is the equivalent command (the script passes absolute paths and deletes the temporary directory afterwards):

```sh
cd "$JOB_DIR"
codex exec --ignore-user-config --ephemeral --skip-git-repo-check \
  --sandbox read-only --disable shell_tool --disable apps --disable plugins \
  --disable multi_agent --disable multi_agent_v2 --disable image_generation \
  -c 'web_search="disabled"' -m gpt-6.1-terra \
  -i "$REPO/spike/fixture.png" --output-schema "$REPO/spike/schema.json" \
  --json --output-last-message "$JOB_DIR/last-message.json" - < "$REPO/spike/prompt.txt"
```

`-i` attaches the image to the initial prompt; the model does not need a shell to read it. `--output-schema` supplies the JSON Schema for the final response, and `--output-last-message` writes that response separately from the JSONL event stream. The supplied schema, including `additionalProperties: false` and all properties listed in `required` at both object levels, was accepted unchanged. This run does not establish which less strict schemas the CLI accepts. The checker verifies the expected image content and most schema constraints; it does not independently implement full JSON Schema validation, so the adapter must validate the entire result itself.

The run's only completed item was `agent_message`; no tool call was observed. However, the prompt's instruction not to use tools is not enforcement, and the documented `shell_tool` switch disables the shell but is not a general all-tools switch. In particular, an `apply_patch` tool can depend on the model's catalog configuration; there is no demonstrated universal flag here that removes it. `--sandbox read-only` is a safeguard, not proof that no tool can be called or that every file-edit route is blocked. Thus the PRD's strict no-tools requirement remains a blocker for claiming full compliance; verify a reliable tool allowlist or other enforcement before building the real adapter. The script ignores user config to avoid configured MCP servers, apps and hooks; this can also bypass a user's custom provider configuration. Validate isolation and provider/auth behavior in the actual deployment environment. A separate initial attempt with `gpt-5.4` exited 1 without a completed result; its precise cause was not retained, so no conclusion about that model is warranted.

The script deletes the per-job directory even on failure and uses a 180-second kill timer. The adapter should also handle cancellation, child-process cleanup, failures, incomplete event streams, and unavailable usage. `--ephemeral` avoids persistent session files, but does not by itself prove all CLI writes are eliminated. Do not log raw event streams or diagnostics without protecting sensitive data.
