# Codex image generation spike

**Result: PASS.** `codex exec` can generate an image with every other tool off, from a prompt passed verbatim, with ordered reference images, using the ChatGPT login.

- Installed CLI: `codex-cli 0.175.0`, logged in with ChatGPT. Source read at tag `rust-v0.175.0` (`codex-rs/ext/image-generation`, `core/src/tools/spec_plan.rs`).
- Model driving the tool: `gpt-6.1-terra`. Image model: `gpt-image-2`, hard-coded in the tool.
- Script: `spike/codex-imagegen.mjs` (modes `plain`, `refs`, `custom`, `probe`). Reports: `spike/results/codex-imagegen/*.json`.
- Four images were generated (plain ×2, refs, one real Character Sheet prompt from job `cde20bfe` with its photo). The Sheet result shows a real person's likeness and is kept out of the repo.

| Run | Images in | Prompt words | Time | Output |
|---|---|---|---|---|
| plain, "9:16" in text | 0 | 23 | 20 s | 941×1672 PNG |
| refs, "16:9" in text | 2 | 37 | 19 s | 1672×941 PNG |
| real Sheet prompt, no ratio | 1 | 216 | 106 s | 1024×1536 PNG |
| plain, `--ephemeral` + `--output-schema` | 0 | 23 | 21 s | 941×1672 PNG |

## How it works

The tool is `image_gen.imagegen`, a client-side extension. It is not a hosted Responses tool. Codex calls the Images endpoint of the ChatGPT backend itself with `size: "auto"` and `quality: "auto"`. Its arguments are `prompt`, `transparent_background`, `gif` (off unless `image_generation_animation`), `referenced_image_paths` (at most 5 absolute paths; this makes it an edit request), and `num_last_images_to_include`.

The tool is offered only when **all** of these hold (`image_generation_available`):

- feature `image_generation` on (stable, default on);
- the plan is **not Free**;
- the provider supports image generation and the model accepts image input;
- the login uses the Codex (ChatGPT) backend. **An API-key login gets no image tool**, so it is never billed per image through this path.

## Findings per question

1. **Event format and file location.** The `--json` stream has **no image item**: `exec`'s JSONL mapper drops it, and only `thread.started`, `turn.*` and `agent_message` appear. The file is written to `$CODEX_HOME/generated_images/<thread_id>/<call_id>.png` (PNG; GIF only for animation). `thread_id` comes from the `thread.started` event. This holds with `--ephemeral` and with `--sandbox read-only`, because the extension writes there itself.
2. **Only image generation enabled.** Same flags and patched catalog as `src/core/runner/codex.ts`, except `image_generation` is left on, plus `tool_mode: "direct"`. The probe run reported `image_gen.imagegen` as its only tool, and it could not run `ls` or write a file. This is the model's own report, not a capture of the request. Re-run a request capture before shipping, as the adapter comment already requires.
3. **Verbatim prompt and ordered references.** In every run the session rollout showed `arguments.prompt` byte-identical to the app's prompt, and `referenced_image_paths` in attachment order. The system text must ask for every attached image to be passed. The real Character prompt has no `@image_1` token, yet the photo was still sent. The refs result placed image 1 left and image 2 right as asked.
4. **Size and ratio.** There is no size argument: the tool always sends `size: "auto"`. The ratio follows the prompt text ("9:16" → 941×1672, "16:9" → 1672×941; no ratio → 1024×1536). The app can steer ratio only by adding it to the prompt.
5. **Refusal and quota.** A failed call is returned to the model as `image generation failed: <message>`. A usage limit becomes `UsageLimitExceeded { limit_id: "image_gen" | "imagegen_premium", resets_at }` on the image item, which the JSONL stream does not carry. On a Free plan or with an API key the tool is simply missing. So the app knows the outcome from (a) whether a file appeared in the thread's folder and (b) a final message under `--output-schema` `{status: "generated" | "failed", reason}`. That schema run returned `{"status":"generated","reason":null}`. Not tested live, to save quota: a real refusal, and an exhausted quota.
6. **Minimum version.** `image_generation` is stable in 0.175.0. The extension's API, the tool arguments and the save path are undocumented and have moved between releases, so this spike proves only 0.175.0.

## Consequences for the adapter

- Use a separate generate mode: today's disabled list minus `image_generation`, the patched catalog with `tool_mode: "direct"`, `--ephemeral`, `--sandbox read-only`, and a status `--output-schema`.
- The fail-closed guard ("any tool item kills the run") stays valid, since the image tool never appears as an item. The guard must not treat a missing image item as an error.
- After exit, take `generated_images/<thread_id>/*`. Exactly one file means success. Copy it into the app's media folder, then delete the thread folder so `~/.codex` does not keep a second copy.
- Do not take the image from stdout. There is none, and the base64 never enters the stream.
- `referenced_image_paths` accepts any absolute path, so the model could attach any local image. The prompt is the app's own and images are copied into the job folder, but keep the job folder the only place the system text points at.
- Timeout: the 216-word Sheet took 106 s, so allow at least 5 minutes.
- Usage: generation counts against the Codex limit, under a separate `image_gen` limit id.
- Spike cleanup: the session files of the runs without `--ephemeral` and the spike's `~/.codex/generated_images` folders were deleted afterwards.
