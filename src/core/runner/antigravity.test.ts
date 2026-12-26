import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { createAntigravityAdapter } from "./antigravity.ts";
import { runStructured } from "./run-structured.ts";
import { RunnerError, type InvokeRequest } from "./types.ts";

const FAKE_AGY = resolve(fileURLToPath(new URL(`./__fixtures__/fake-agy.${process.platform === "win32" ? "cmd" : "mjs"}`, import.meta.url)));

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "prompt-studio-agy-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

interface RecordedEntry {
  type: string;
  argv?: string[];
  cwd?: string;
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
}

async function readRecords(path: string): Promise<RecordedEntry[]> {
  const raw = await readFile(path, "utf8");
  return raw
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RecordedEntry);
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForFile(path: string, timeoutMs = 2000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const content = await readFile(path, "utf8");
      if (content.trim()) return content.trim();
    } catch {}
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timed out waiting for ${path}`);
}

function makeBaseReq(workDir: string, overrides?: Partial<InvokeRequest>): InvokeRequest {
  return {
    system: "System instructions.",
    prompt: "Analyze the images.",
    images: [],
    jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
    schemaName: "test_schema",
    workDir,
    signal: new AbortController().signal,
    ...overrides,
  };
}

describe("createAntigravityAdapter", () => {
  it("sends ACP messages in order, passes images before combined text, keeps default model, and maps usage", async () => {
    const dir = await makeTempDir();
    const workDir = await makeTempDir();
    const recordFile = join(dir, "records.ndjson");
    const img1Path = join(dir, "one.png");
    const img2Path = join(dir, "two.jpg");
    const img1Bytes = Buffer.from("png-bytes-1");
    const img2Bytes = Buffer.from("jpeg-bytes-2");
    await writeFile(img1Path, img1Bytes);
    await writeFile(img2Path, img2Bytes);

    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: { FAKE_AGY_MODE: "success", FAKE_AGY_RECORD_FILE: recordFile },
    });

    const result = await adapter.invoke(
      makeBaseReq(workDir, {
        images: [
          { path: img1Path, mimeType: "image/png" },
          { path: img2Path, mimeType: "image/jpeg" },
        ],
      }),
    );

    expect(adapter.id).toBe("antigravity");
    expect(result.output).toBe('{"ok":true}');
    expect(result.model).toBe("gemini-4-hydrogen-high");
    expect(result.usage).toEqual({
      inputTokens: 120,
      outputTokens: 30,
      reasoningTokens: 12,
      cacheReadTokens: 40,
      cacheWriteTokens: 0,
    });
    expect(result.meta).toEqual({ stopReason: "end_turn" });

    const records = await readRecords(recordFile);
    const startup = records.find((r) => r.type === "startup");
    expect(startup?.argv).toEqual(["acp", "--sandbox", "--include-default-customizations=false"]);
    expect(await realpath(startup?.cwd as string)).toBe(await realpath(workDir));

    const requests = records.filter((r) => r.type === "request");
    expect(requests.map((r) => r.method)).toEqual([
      "initialize",
      "session/new",
      "session/set_mode",
      "session/prompt",
    ]);

    expect(requests[2]!.params).toEqual({ sessionId: "fake-session-1", modeId: "plan" });

    const promptBlocks = requests[3]!.params?.prompt as Array<Record<string, unknown>>;
    expect(promptBlocks).toEqual([
      { type: "image", mimeType: "image/png", data: img1Bytes.toString("base64") },
      { type: "image", mimeType: "image/jpeg", data: img2Bytes.toString("base64") },
      { type: "text", text: "System instructions.\n\nAnalyze the images." },
    ]);
  });

  it("runs on an app-managed account when it gets that account's folder", async () => {
    const dir = await makeTempDir();
    const recordFile = join(dir, "records.ndjson");
    await createAntigravityAdapter({ command: FAKE_AGY, env: { FAKE_AGY_RECORD_FILE: recordFile }, geminiDir: "/account" }).invoke(makeBaseReq(dir));
    const startup = (await readRecords(recordFile)).find((r) => r.type === "startup");
    expect(startup?.argv?.slice(-2)).toEqual(["--gemini-dir", "/account"]);
  });

  it("calls session/set_model when req.model is provided and integrates with runStructured", async () => {
    const dir = await makeTempDir();
    const recordFile = join(dir, "records.ndjson");

    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: {
        FAKE_AGY_MODE: "success",
        FAKE_AGY_RECORD_FILE: recordFile,
        FAKE_AGY_RESPONSE: '```json\n{"color":"blue","count":2}\n```',
      },
    });

    const Schema = z.object({ color: z.string(), count: z.number() });
    const res = await runStructured(adapter, {
      model: "gemini-4-hydrogen-low",
      system: "Be concise.",
      prompt: "Describe.",
      images: [],
      schema: Schema,
      schemaName: "color_count",
    });

    expect(res.data).toEqual({ color: "blue", count: 2 });
    expect(res.model).toBe("gemini-4-hydrogen-low");
    expect(res.attempts).toBe(1);

    const records = await readRecords(recordFile);
    const methods = records.filter((r) => r.type === "request").map((r) => r.method);
    expect(methods).toEqual([
      "initialize",
      "session/new",
      "session/set_mode",
      "session/set_model",
      "session/prompt",
    ]);
    const setModel = records.find((r) => r.method === "session/set_model");
    expect(setModel?.params).toEqual({ sessionId: "fake-session-1", modelId: "gemini-4-hydrogen-low" });
  });

  it("cancels session/request_permission and completes when no tool executes", async () => {
    const dir = await makeTempDir();
    const workDir = await makeTempDir();
    const recordFile = join(dir, "records.ndjson");

    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: { FAKE_AGY_MODE: "permission-request", FAKE_AGY_RECORD_FILE: recordFile },
    });

    const result = await adapter.invoke(makeBaseReq(workDir));
    expect(result.output).toBe('{"ok":true}');

    const records = await readRecords(recordFile);
    const reply = records.find((r) => r.type === "client_response" && r.id === 9001);
    expect(reply?.result).toEqual({ outcome: { outcome: "cancelled" } });
  });

  it("fails with runner-failed if the agent executes a tool call", async () => {
    const workDir = await makeTempDir();
    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: { FAKE_AGY_MODE: "tool-call" },
    });

    await expect(adapter.invoke(makeBaseReq(workDir))).rejects.toMatchObject({
      name: "RunnerError",
      runner: "antigravity",
      kind: "runner-failed",
    });
  });

  it("maps ENOENT to unavailable", async () => {
    const workDir = await makeTempDir();
    const adapter = createAntigravityAdapter({
      command: "/nonexistent/path/to/agy-binary-missing",
    });

    await expect(adapter.invoke(makeBaseReq(workDir))).rejects.toMatchObject({
      name: "RunnerError",
      runner: "antigravity",
      kind: "unavailable",
    });
  });

  it("maps auth errors to auth and redacts secrets from detail", async () => {
    const workDir = await makeTempDir();
    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: {
        FAKE_AGY_MODE: "jsonrpc-error",
        FAKE_AGY_ERROR_MESSAGE: "Not signed in. Run agy acp --login (Bearer ya29.secret_token_12345)",
      },
    });

    let caught: unknown;
    try {
      await adapter.invoke(makeBaseReq(workDir));
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(RunnerError);
    const err = caught as RunnerError;
    expect(err.kind).toBe("auth");
    expect(err.detail).toBeDefined();
    expect(err.detail).not.toContain("ya29.secret_token_12345");
    expect(err.detail).toContain("[REDACTED]");
  });

  it("maps model safety refusal to refused", async () => {
    const workDir = await makeTempDir();
    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: {
        FAKE_AGY_MODE: "success",
        FAKE_AGY_STOP_REASON: "refusal",
        FAKE_AGY_RESPONSE: "I cannot process this request.",
      },
    });

    await expect(adapter.invoke(makeBaseReq(workDir))).rejects.toMatchObject({
      name: "RunnerError",
      runner: "antigravity",
      kind: "refused",
    });
  });

  it("maps JSON-RPC error and unexpected crash to runner-failed", async () => {
    const workDir = await makeTempDir();

    const rpcErrAdapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: {
        FAKE_AGY_MODE: "jsonrpc-error",
        FAKE_AGY_ERROR_MESSAGE: "Internal server failure",
      },
    });
    await expect(rpcErrAdapter.invoke(makeBaseReq(workDir))).rejects.toMatchObject({
      runner: "antigravity",
      kind: "runner-failed",
    });

    const crashAdapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: {
        FAKE_AGY_MODE: "crash",
        FAKE_AGY_STDERR: "unexpected worker panic",
      },
    });
    await expect(crashAdapter.invoke(makeBaseReq(workDir))).rejects.toMatchObject({
      runner: "antigravity",
      kind: "runner-failed",
      detail: expect.stringContaining("unexpected worker panic"),
    });
  });

  it("kills the spawned process on abort and maps timeout via runStructured", async () => {
    const dir = await makeTempDir();
    const workDir = await makeTempDir();
    const pidFile = join(dir, "agy.pid");
    const ctrl = new AbortController();

    const adapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: { FAKE_AGY_MODE: "hang", FAKE_AGY_PID_FILE: pidFile },
    });

    const promise = adapter.invoke(makeBaseReq(workDir, { signal: ctrl.signal }));
    const pidText = await waitForFile(pidFile);
    const pid = Number(pidText);
    expect(isPidAlive(pid)).toBe(true);

    ctrl.abort(new Error("user cancelled"));
    await expect(promise).rejects.toMatchObject({
      name: "RunnerError",
      runner: "antigravity",
      kind: "aborted",
    });
    expect(isPidAlive(pid)).toBe(false);

    // Also verify runStructured timeout kills the hanging process.
    const pidFileTimeout = join(dir, "agy-timeout.pid");
    const timeoutAdapter = createAntigravityAdapter({
      command: FAKE_AGY,
      env: { FAKE_AGY_MODE: "hang", FAKE_AGY_PID_FILE: pidFileTimeout },
    });
    const Schema = z.object({ ok: z.boolean() });
    await expect(
      runStructured(timeoutAdapter, {
        system: "sys",
        prompt: "go",
        images: [],
        schema: Schema,
        schemaName: "ok_schema",
        // Long enough for the fake CLI to start and write its pid on slow CI runners.
        timeoutMs: 1500,
      }),
    ).rejects.toMatchObject({ kind: "timeout" });

    const timeoutPid = Number(await waitForFile(pidFileTimeout));
    expect(isPidAlive(timeoutPid)).toBe(false);
  });
});
