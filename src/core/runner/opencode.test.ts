import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { createOpenCodeAdapter } from "./opencode.ts";
import { runStructured } from "./run-structured.ts";
import { RunnerError } from "./types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fakeCli = join(here, "__fixtures__", `fake-opencode.${process.platform === "win32" ? "cmd" : "mjs"}`);
const Shape = z.object({ color: z.string(), count: z.number() });

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ps-opencode-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("createOpenCodeAdapter", () => {
  it("runs fake-opencode through runStructured, sends flags/images/env, and extracts text + usage", async () => {
    const dir = await makeTempDir();
    const recordFile = join(dir, "record.jsonl");
    const img1 = join(dir, "one.png");
    const img2 = join(dir, "two.jpg");
    await writeFile(img1, "png-bytes");
    await writeFile(img2, "jpg-bytes");

    const adapter = createOpenCodeAdapter({
      command: fakeCli,
      env: {
        FAKE_OPENCODE_MODE: "success",
        FAKE_OPENCODE_RECORD_FILE: recordFile,
      },
    });

    const res = await runStructured(adapter, {
      model: "provider/vision-model",
      system: "System rules here.",
      prompt: "Analyze @image_1 and @image_2.",
      images: [
        { path: img1, mimeType: "image/png" },
        { path: img2, mimeType: "image/jpeg" },
      ],
      schema: Shape,
      schemaName: "shape",
    });

    expect(res.data).toEqual({ color: "blue", count: 3 });
    expect(res.attempts).toBe(1);
    expect(res.usage).toEqual({
      inputTokens: 1200,
      outputTokens: 45,
      reasoningTokens: 80,
      cacheReadTokens: 10,
      cacheWriteTokens: 5,
    });

    const recorded = JSON.parse((await readFile(recordFile, "utf8")).trim()) as {
      argv: string[];
      stdin: string;
      cwd: string;
      env: Record<string, string>;
    };
    expect(recorded.argv.slice(0, 7)).toEqual([
      "run",
      "--standalone",
      "--archived",
      "--format",
      "json",
      "-m",
      "provider/vision-model",
    ]);
    expect(recorded.argv.slice(7)).toEqual(["-f", img1, "-f", img2]);
    expect(recorded.stdin).toContain("System rules here.");
    expect(recorded.stdin).toContain("Analyze @image_1 and @image_2.");
    expect(recorded.cwd).toContain("prompt-studio-job-");

    expect(recorded.env.OPENCODE_DISABLE_PROJECT_CONFIG).toBe("1");
    expect(recorded.env.OPENCODE_DISABLE_CLAUDE_CODE).toBe("1");
    expect(recorded.env.OPENCODE_DISABLE_CLAUDE_CODE_PROMPT).toBe("1");
    expect(recorded.env.OPENCODE_DISABLE_CLAUDE_CODE_SKILLS).toBe("1");
    expect(JSON.parse(recorded.env.OPENCODE_CONFIG_CONTENT!)).toEqual({
      permissions: [{ action: "*", resource: "*", effect: "deny" }],
      automations: false,
      snapshots: false,
    });
  });

  it("retries once via runStructured when first NDJSON output fails schema validation", async () => {
    const dir = await makeTempDir();
    const marker = join(dir, "attempt.marker");
    const adapter = createOpenCodeAdapter({
      command: fakeCli,
      env: {
        FAKE_OPENCODE_MODE: "success",
        FAKE_OPENCODE_RETRY_MARKER: marker,
      },
    });

    const res = await runStructured(adapter, {
      system: "sys",
      prompt: "describe",
      images: [],
      schema: Shape,
      schemaName: "shape",
    });

    expect(res.attempts).toBe(2);
    expect(res.data).toEqual({ color: "blue", count: 3 });
    expect(res.usage).toEqual({
      inputTokens: 2400,
      outputTokens: 90,
      reasoningTokens: 160,
      cacheReadTokens: 20,
      cacheWriteTokens: 10,
    });
  });

  it("fails with runner-failed if any tool call appears in the event stream", async () => {
    const adapter = createOpenCodeAdapter({
      command: fakeCli,
      env: { FAKE_OPENCODE_MODE: "tool_call" },
    });

    await expect(
      runStructured(adapter, {
        system: "sys",
        prompt: "describe",
        images: [],
        schema: Shape,
        schemaName: "shape",
      }),
    ).rejects.toMatchObject({
      name: "RunnerError",
      runner: "opencode",
      kind: "runner-failed",
    });
  });

  it("maps NDJSON error events to runner-failed or auth", async () => {
    const serverErrAdapter = createOpenCodeAdapter({
      command: fakeCli,
      env: { FAKE_OPENCODE_MODE: "error" },
    });
    await expect(
      runStructured(serverErrAdapter, {
        system: "sys",
        prompt: "describe",
        images: [],
        schema: Shape,
        schemaName: "shape",
      }),
    ).rejects.toMatchObject({
      runner: "opencode",
      kind: "runner-failed",
      detail: expect.stringContaining("Upstream model overloaded"),
    });

    const authErrAdapter = createOpenCodeAdapter({
      command: fakeCli,
      env: { FAKE_OPENCODE_MODE: "error_auth" },
    });
    await expect(
      runStructured(authErrAdapter, {
        system: "sys",
        prompt: "describe",
        images: [],
        schema: Shape,
        schemaName: "shape",
      }),
    ).rejects.toMatchObject({
      runner: "opencode",
      kind: "auth",
    });
  });

  it("maps non-zero exit without error events to runner-failed with short detail", async () => {
    const adapter = createOpenCodeAdapter({
      command: fakeCli,
      env: { FAKE_OPENCODE_MODE: "nonzero" },
    });
    const err = await runStructured(adapter, {
      system: "sys",
      prompt: "describe",
      images: [],
      schema: Shape,
      schemaName: "shape",
    }).catch((e) => e);

    expect(err).toBeInstanceOf(RunnerError);
    expect(err).toMatchObject({
      runner: "opencode",
      kind: "runner-failed",
      detail: "fatal: unexpected crash",
    });
  });

  it("maps missing binary to unavailable", async () => {
    const adapter = createOpenCodeAdapter({ command: "/nonexistent/opencode-binary-xyz" });
    await expect(
      runStructured(adapter, {
        system: "sys",
        prompt: "describe",
        images: [],
        schema: Shape,
        schemaName: "shape",
      }),
    ).rejects.toMatchObject({
      runner: "opencode",
      kind: "unavailable",
    });
  });

  it("kills hanging process on abort and maps to aborted", async () => {
    const adapter = createOpenCodeAdapter({
      command: fakeCli,
      env: { FAKE_OPENCODE_MODE: "hang" },
    });
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 50);

    await expect(
      runStructured(adapter, {
        system: "sys",
        prompt: "describe",
        images: [],
        schema: Shape,
        schemaName: "shape",
        signal: ctrl.signal,
      }),
    ).rejects.toMatchObject({
      runner: "opencode",
      kind: "aborted",
    });
  });
});
