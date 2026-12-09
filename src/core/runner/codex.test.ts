import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCodexAdapter } from "./codex.ts";
import type { InvokeRequest, RunnerErrorKind } from "./types.ts";

const FAKE = fileURLToPath(new URL(`./__fixtures__/fake-codex.${process.platform === "win32" ? "cmd" : "mjs"}`, import.meta.url));
const schema = { type: "object", additionalProperties: false, required: ["color"], properties: { color: { type: "string" } } };

let dir: string;
let record: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "codex-test-"));
  record = join(dir, "record.json");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const adapter = (scenario: string) =>
  createCodexAdapter({ command: FAKE, env: { FAKE_RECORD: record, FAKE_SCENARIO: scenario } });

const request = (over: Partial<InvokeRequest> = {}): InvokeRequest => ({
  system: "be precise",
  prompt: "describe @image_1 and @image_2",
  images: [],
  jsonSchema: schema,
  schemaName: "color",
  workDir: dir,
  signal: new AbortController().signal,
  ...over,
});

const recorded = async () => JSON.parse(await readFile(record, "utf8"));
const failure = (kind: RunnerErrorKind) => ({ name: "RunnerError", runner: "codex", kind });
const valuesOf = (argv: string[], flag: string) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]!] : []));

describe("codex adapter", () => {
  it("builds argv and stdin, and returns the answer with usage", async () => {
    const first = join(dir, "a,comma.png");
    const second = join(dir, "b.jpg");
    await writeFile(first, "first");
    await writeFile(second, "second");

    const res = await adapter("success").invoke(
      request({
        model: "gpt-test",
        images: [
          { path: first, mimeType: "image/png" },
          { path: second, mimeType: "image/jpeg" },
        ],
      }),
    );

    expect(res).toEqual({
      output: '{"color":"blue"}',
      usage: { inputTokens: 17134, outputTokens: 60, reasoningTokens: 5, cacheReadTokens: 100, cacheWriteTokens: 0 },
    });

    const { argv, stdin } = await recorded();
    expect(argv[0]).toBe("exec");
    expect(argv.at(-1)).toBe("-");
    expect(argv.at(-2)).toBe("--json");
    expect(argv).toEqual(expect.arrayContaining(["--ignore-user-config", "--ephemeral", "--skip-git-repo-check"]));
    expect(valuesOf(argv, "--sandbox")).toEqual(["read-only"]);
    expect(valuesOf(argv, "-m")).toEqual(["gpt-test"]);
    expect(stdin).toBe("describe @image_1 and @image_2");

    const images = valuesOf(argv, "-i");
    expect(images).toEqual([join(dir, "image_1.png"), join(dir, "image_2.jpg")]);
    expect(await Promise.all(images.map((p) => readFile(p, "utf8")))).toEqual(["first", "second"]);

    const [schemaFile] = valuesOf(argv, "--output-schema");
    expect(schemaFile!.startsWith(dir)).toBe(true);
    expect(JSON.parse(await readFile(schemaFile!, "utf8"))).toEqual(schema);
    expect(await readFile(join(dir, "system.md"), "utf8")).toBe("be precise");
  });

  it("disables tools by feature flag, config and model catalog", async () => {
    await adapter("success").invoke(request());
    const { argv } = await recorded();

    expect(argv).not.toContain("-m");
    expect(valuesOf(argv, "--disable")).toEqual(
      expect.arrayContaining(["shell_tool", "unified_exec", "view_image", "multi_agent", "apps", "plugins", "goals", "hooks"]),
    );
    const config = valuesOf(argv, "-c");
    expect(config).toEqual(
      expect.arrayContaining([
        'web_search="disabled"',
        "tools.experimental_request_user_input.enabled=false",
        `model_catalog_json=${JSON.stringify(join(dir, "model-catalog.json"))}`,
        `model_instructions_file=${JSON.stringify(join(dir, "system.md"))}`,
      ]),
    );

    const catalog = JSON.parse(await readFile(join(dir, "model-catalog.json"), "utf8"));
    expect(catalog.models[0]).toMatchObject({
      slug: "gpt-test",
      apply_patch_tool_type: null,
      shell_type: "disabled",
      tool_mode: "direct",
      multi_agent_version: null,
      experimental_supported_tools: [],
      supports_search_tool: false,
    });
  });

  it.each([
    ["api-error", "runner-failed"],
    ["crash", "runner-failed"],
    ["truncated", "runner-failed"],
    ["tool", "runner-failed"],
    ["auth", "auth"],
    ["refusal", "refused"],
    ["policy", "refused"],
  ] as const)("maps %s to %s", async (scenario, kind) => {
    await expect(adapter(scenario).invoke(request())).rejects.toMatchObject(failure(kind));
  });

  it("never starts a run without the model catalog", async () => {
    await expect(adapter("no-catalog").invoke(request())).rejects.toMatchObject(failure("runner-failed"));
    await expect(recorded()).rejects.toThrow(/ENOENT/);
  });

  it("redacts diagnostics", async () => {
    await expect(adapter("crash").invoke(request())).rejects.toMatchObject({ detail: "thread panicked: boom [redacted]" });
  });

  it("reports a missing binary as unavailable", async () => {
    const missing = createCodexAdapter({ command: join(dir, "nope") });
    await expect(missing.invoke(request())).rejects.toMatchObject(failure("unavailable"));
  });

  it("kills the process on abort", async () => {
    const controller = new AbortController();
    const run = adapter("hang").invoke(request({ signal: controller.signal }));
    const rejected = expect(run).rejects.toMatchObject(failure("aborted"));
    const { pid } = await vi.waitFor(recorded, { timeout: 5000 });
    controller.abort();
    await rejected;
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 5000 });
  });
});
