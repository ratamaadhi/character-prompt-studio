import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClaudeCodeAdapter } from "./claude-code.ts";
import type { InvokeRequest, RunnerErrorKind } from "./types.ts";

const FAKE = fileURLToPath(new URL(`./__fixtures__/fake-claude.${process.platform === "win32" ? "cmd" : "mjs"}`, import.meta.url));
const schema = { type: "object", additionalProperties: false, required: ["color"], properties: { color: { type: "string" } } };

let dir: string;
let record: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "claude-test-"));
  record = join(dir, "record.json");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const adapter = (scenario: string) =>
  createClaudeCodeAdapter({ command: FAKE, env: { FAKE_RECORD: record, FAKE_SCENARIO: scenario } });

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
const failure = (kind: RunnerErrorKind) => ({ name: "RunnerError", runner: "claude-code", kind });

describe("claude-code adapter", () => {
  it("builds argv and stdin, and returns structured output, usage and model", async () => {
    vi.stubEnv("CLAUDECODE", "1");
    const first = join(dir, "a.png");
    const second = join(dir, "b.jpg");
    await writeFile(first, "first");
    await writeFile(second, "second");

    const res = await adapter("success").invoke(
      request({
        model: "haiku",
        images: [
          { path: first, mimeType: "image/png" },
          { path: second, mimeType: "image/jpeg" },
        ],
      }),
    );

    expect(res).toEqual({
      output: { color: "blue" },
      model: "claude-haiku-5-5",
      usage: { inputTokens: 1740, outputTokens: 171, reasoningTokens: 0, cacheReadTokens: 10, cacheWriteTokens: 1728 },
    });

    const { argv, stdin, claudeCode } = await recorded();
    const valueOf = (flag: string) => argv[argv.indexOf(flag) + 1];
    expect(argv[0]).toBe("-p");
    expect(valueOf("--input-format")).toBe("stream-json");
    expect(valueOf("--output-format")).toBe("stream-json");
    expect(argv).toContain("--verbose");
    expect(JSON.parse(valueOf("--json-schema"))).toEqual(schema);
    expect(valueOf("--model")).toBe("haiku");
    expect(valueOf("--tools")).toBe("");
    expect(argv).toEqual(expect.arrayContaining(["--strict-mcp-config", "--safe-mode", "--no-session-persistence"]));
    expect(valueOf("--system-prompt")).toBe("be precise");
    expect(claudeCode).toBeNull();
    expect(JSON.parse(stdin).message.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from("first").toString("base64") } },
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from("second").toString("base64") } },
      { type: "text", text: "describe @image_1 and @image_2" },
    ]);
  });

  it("omits --model for the runner default", async () => {
    await adapter("success").invoke(request());
    expect((await recorded()).argv).not.toContain("--model");
  });

  it.each([
    ["api-error", "runner-failed"],
    ["error-exit-zero", "runner-failed"],
    ["crash", "runner-failed"],
    ["auth", "auth"],
    ["refusal", "refused"],
    ["tools", "runner-failed"],
  ] as const)("maps %s to %s", async (scenario, kind) => {
    await expect(adapter(scenario).invoke(request())).rejects.toMatchObject(failure(kind));
  });

  it("carries the model's reason on refusal and redacts diagnostics", async () => {
    await expect(adapter("refusal").invoke(request())).rejects.toThrow("I can't help with describing this image.");
    await expect(adapter("crash").invoke(request())).rejects.toMatchObject({ detail: "fatal: boom token [redacted]" });
  });

  it("reports a missing binary as unavailable", async () => {
    const missing = createClaudeCodeAdapter({ command: join(dir, "nope") });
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
