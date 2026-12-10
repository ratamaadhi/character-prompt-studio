import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listModels } from "./models.ts";

describe("listModels", () => {
  const tempDirs: string[] = [];

  /** PATH holding one fake CLI that prints `stdout`. */
  async function fakeCli(name: string, stdout: string, exitCode = 0): Promise<Record<string, string>> {
    const dir = await mkdtemp(join(tmpdir(), "prompt-studio-models-test-"));
    tempDirs.push(dir);
    await writeFile(join(dir, "out.txt"), stdout);
    const file = join(dir, name + (process.platform === "win32" ? ".cmd" : ""));
    await writeFile(file, process.platform === "win32" ? `@echo off\r\ntype "${join(dir, "out.txt")}"\r\nexit /b ${exitCode}\r\n` : `#!/bin/sh\ncat '${join(dir, "out.txt")}'\nexit ${exitCode}\n`);
    await chmod(file, 0o755);
    return { PATH: `${dir}${delimiter}/bin${delimiter}/usr/bin` };
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("keeps only Codex models that are listed and read images", async () => {
    const env = await fakeCli(
      "codex",
      JSON.stringify({
        models: [
          { slug: "a", display_name: "Model A", visibility: "list", input_modalities: ["text", "image"] },
          { slug: "hidden", visibility: "hide", input_modalities: ["text", "image"] },
          { slug: "text-only", visibility: "list", input_modalities: ["text"] },
        ],
      }),
    );
    expect(await listModels("codex", { env })).toEqual([{ id: "a", label: "Model A" }]);
  });

  it("reads OpenCode provider/model lines and ignores other output", async () => {
    const env = await fakeCli("opencode", "Loading models\nopenai/gpt\nrouter/vendor/model\nopenai/gpt\n");
    expect(await listModels("opencode", { env })).toEqual([
      { id: "openai/gpt", label: "openai/gpt" },
      { id: "router/vendor/model", label: "router/vendor/model" },
    ]);
  });

  it("reads Antigravity tab-separated lines", async () => {
    const env = await fakeCli("agy", "Fetching available models...\ngemini-high\tGemini (High)\n");
    expect(await listModels("antigravity", { env })).toEqual([{ id: "gemini-high", label: "Gemini (High)" }]);
  });

  it("uses the supplied executable path for model listing", async () => {
    const env = await fakeCli("custom-cli", "manual/model\n");
    const command = join(env.PATH!.split(delimiter)[0]!, `custom-cli${process.platform === "win32" ? ".cmd" : ""}`);
    expect(await listModels("opencode", { command, env: { PATH: "/bin:/usr/bin" } })).toEqual([{ id: "manual/model", label: "manual/model" }]);
  });

  it("returns an empty list when the CLI fails or prints garbage", async () => {
    expect(await listModels("opencode", { env: await fakeCli("opencode", "openai/gpt\n", 1) })).toEqual([]);
    expect(await listModels("codex", { env: await fakeCli("codex", "not json") })).toEqual([]);
  });

  it("lists an API connection's models with its key, and nothing on an error", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const respond = (status: number): typeof fetch => async (url, init) => {
      calls.push([String(url), init]);
      return new Response(JSON.stringify({ data: [{ id: "z" }, { id: "a" }] }), { status });
    };
    const connection = { baseURL: "https://example.test/v1/", apiKey: "sk-test" };

    expect(await listModels("openai-compatible", { connection, fetch: respond(200) })).toEqual([
      { id: "a", label: "a" },
      { id: "z", label: "z" },
    ]);
    expect(calls[0]?.[0]).toBe("https://example.test/v1/models");
    expect(calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer sk-test" });
    expect(await listModels("openai-compatible", { connection, fetch: respond(404) })).toEqual([]);
  });
});
