import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { createOpenAICompatibleAdapter } from "./openai-compatible.ts";
import { runStructured } from "./run-structured.ts";
import { RunnerError } from "./types.ts";

const Shape = z.object({ color: z.string(), count: z.number() });

interface RecordedRequest {
  url: string | undefined;
  method: string | undefined;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown>;
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

async function startServer(
  handler: (req: RecordedRequest, res: ServerResponse, rawReq: IncomingMessage) => void | Promise<void>,
): Promise<{ baseURL: string; requests: RecordedRequest[] }> {
  const requests: RecordedRequest[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {}
    const recorded: RecordedRequest = {
      url: req.url,
      method: req.method,
      headers: req.headers,
      body,
    };
    requests.push(recorded);
    await handler(recorded, res, req);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as { port: number };
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  );
  return { baseURL: `http://127.0.0.1:${addr.port}/v1`, requests };
}

async function makeTempImages(): Promise<{ img1: string; img2: string }> {
  const dir = await mkdtemp(join(tmpdir(), "ps-api-test-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  const img1 = join(dir, "a.png");
  const img2 = join(dir, "b.webp");
  await writeFile(img1, Buffer.from("png-1"));
  await writeFile(img2, Buffer.from("webp-2"));
  return { img1, img2 };
}

describe("createOpenAICompatibleAdapter", () => {
  it("sends system + ordered images, parses content + usage, and records structuredMode", async () => {
    const { img1, img2 } = await makeTempImages();
    const { baseURL, requests } = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          model: "gpt-test-resolved",
          choices: [
            {
              finish_reason: "stop",
              message: { content: '{"color":"green","count":4}' },
            },
          ],
          usage: {
            prompt_tokens: 200,
            completion_tokens: 20,
            prompt_tokens_details: { cached_tokens: 50 },
            completion_tokens_details: { reasoning_tokens: 5 },
          },
        }),
      );
    });

    const adapter = createOpenAICompatibleAdapter({
      baseURL: `${baseURL}/`,
      apiKey: "sk-test-secret-123",
      defaultModel: "gpt-test",
    });

    const res = await runStructured(adapter, {
      system: "You are a vision analyst.",
      prompt: "Describe both images.",
      images: [
        { path: img1, mimeType: "image/png" },
        { path: img2, mimeType: "image/webp" },
      ],
      schema: Shape,
      schemaName: "shape_report",
    });

    expect(res.data).toEqual({ color: "green", count: 4 });
    expect(res.model).toBe("gpt-test-resolved");
    expect(res.meta).toEqual({ structuredMode: "json_schema" });
    expect(res.usage).toEqual({
      inputTokens: 200,
      outputTokens: 20,
      cacheReadTokens: 50,
      reasoningTokens: 5,
    });

    expect(requests).toHaveLength(1);
    const req = requests[0]!;
    expect(req.url).toBe("/v1/chat/completions");
    expect(req.method).toBe("POST");
    expect(req.headers.authorization).toBe("Bearer sk-test-secret-123");
    expect(req.body.model).toBe("gpt-test");
    expect(req.body.response_format).toMatchObject({
      type: "json_schema",
      json_schema: { name: "shape_report", strict: true },
    });
    const messages = req.body.messages as Array<{ role: string; content: unknown }>;
    expect(messages[0]).toEqual({ role: "system", content: "You are a vision analyst." });
    expect(messages[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: expect.stringContaining("Describe both images.") },
        { type: "image_url", image_url: { url: `data:image/png;base64,${Buffer.from("png-1").toString("base64")}` } },
        { type: "image_url", image_url: { url: `data:image/webp;base64,${Buffer.from("webp-2").toString("base64")}` } },
      ],
    });
  });

  it("falls back json_schema -> json_object when provider rejects response_format", async () => {
    const { baseURL, requests } = await startServer((req, res) => {
      const rf = req.body.response_format as { type?: string } | undefined;
      if (rf?.type === "json_schema") {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "response_format type json_schema is not supported" } }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: '{"color":"red","count":1}' } }],
        }),
      );
    });

    const adapter = createOpenAICompatibleAdapter({
      baseURL,
      apiKey: "sk-test",
      defaultModel: "m1",
    });

    const res = await runStructured(adapter, {
      system: "sys",
      prompt: "p",
      images: [],
      schema: Shape,
      schemaName: "shape",
    });

    expect(requests.map((r) => (r.body.response_format as { type?: string } | undefined)?.type)).toEqual([
      "json_schema",
      "json_object",
    ]);
    expect(res.meta).toEqual({ structuredMode: "json_object" });
    expect(res.data).toEqual({ color: "red", count: 1 });
  });

  it("falls back json_schema -> json_object -> prompt and omits response_format on prompt", async () => {
    const { baseURL, requests } = await startServer((req, res) => {
      const rf = req.body.response_format as { type?: string } | undefined;
      if (rf?.type === "json_schema") {
        res.writeHead(422, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "json_schema is unsupported for this model" } }));
        return;
      }
      if (rf?.type === "json_object") {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "response_format parameter is unsupported" } }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: '{"color":"yellow","count":2}' } }],
        }),
      );
    });

    const adapter = createOpenAICompatibleAdapter({
      baseURL,
      apiKey: "sk-test",
      defaultModel: "m1",
    });

    const res = await runStructured(adapter, {
      system: "sys",
      prompt: "p",
      images: [],
      schema: Shape,
      schemaName: "shape",
    });

    expect(requests.map((r) => r.body.response_format)).toEqual([
      expect.objectContaining({ type: "json_schema" }),
      { type: "json_object" },
      undefined,
    ]);
    expect(res.meta).toEqual({ structuredMode: "prompt" });
    expect(res.data).toEqual({ color: "yellow", count: 2 });
  });

  it("starts at conn.structuredMode when specified and does not fall back on unrelated 400", async () => {
    const { baseURL, requests } = await startServer((_req, res) => {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Unknown model m1" } }));
    });

    const adapter = createOpenAICompatibleAdapter({
      baseURL,
      apiKey: "sk-test",
      defaultModel: "m1",
      structuredMode: "json_object",
    });

    await expect(
      runStructured(adapter, {
        system: "sys",
        prompt: "p",
        images: [],
        schema: Shape,
        schemaName: "shape",
      }),
    ).rejects.toMatchObject({
      runner: "openai-compatible",
      kind: "runner-failed",
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.response_format).toEqual({ type: "json_object" });
  });

  it("maps 401/403 to auth and 500 to runner-failed", async () => {
    const authServer = await startServer((_req, res) => {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid key" } }));
    });
    const authAdapter = createOpenAICompatibleAdapter({
      baseURL: authServer.baseURL,
      apiKey: "sk-bad",
      defaultModel: "m1",
    });
    await expect(
      runStructured(authAdapter, { system: "s", prompt: "p", images: [], schema: Shape, schemaName: "s" }),
    ).rejects.toMatchObject({ runner: "openai-compatible", kind: "auth" });

    const errServer = await startServer((_req, res) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("Internal server error");
    });
    const errAdapter = createOpenAICompatibleAdapter({
      baseURL: errServer.baseURL,
      apiKey: "sk-ok",
      defaultModel: "m1",
    });
    await expect(
      runStructured(errAdapter, { system: "s", prompt: "p", images: [], schema: Shape, schemaName: "s" }),
    ).rejects.toMatchObject({ runner: "openai-compatible", kind: "runner-failed", detail: "Internal server error" });
  });

  it("maps network failure to unavailable", async () => {
    const adapter = createOpenAICompatibleAdapter({
      baseURL: "http://127.0.0.1:1",
      apiKey: "sk-test",
      defaultModel: "m1",
      fetch: async () => {
        throw new TypeError("fetch failed: ECONNREFUSED");
      },
    });

    await expect(
      runStructured(adapter, { system: "s", prompt: "p", images: [], schema: Shape, schemaName: "s" }),
    ).rejects.toMatchObject({ runner: "openai-compatible", kind: "unavailable" });
  });

  it("maps content_filter and refusal field to refused", async () => {
    const filterServer = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "content_filter", message: { content: null } }] }));
    });
    const filterAdapter = createOpenAICompatibleAdapter({
      baseURL: filterServer.baseURL,
      apiKey: "sk-test",
      defaultModel: "m1",
    });
    await expect(
      runStructured(filterAdapter, { system: "s", prompt: "p", images: [], schema: Shape, schemaName: "s" }),
    ).rejects.toMatchObject({ runner: "openai-compatible", kind: "refused" });

    const refusalServer = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: null, refusal: "Safety policy violation" } }],
        }),
      );
    });
    const refusalAdapter = createOpenAICompatibleAdapter({
      baseURL: refusalServer.baseURL,
      apiKey: "sk-test",
      defaultModel: "m1",
    });
    await expect(
      runStructured(refusalAdapter, { system: "s", prompt: "p", images: [], schema: Shape, schemaName: "s" }),
    ).rejects.toMatchObject({
      runner: "openai-compatible",
      kind: "refused",
      message: expect.stringContaining("Safety policy violation"),
    });
  });

  it("passes req.signal to fetch and maps abort to aborted", async () => {
    const { baseURL } = await startServer(() => {
      // Never respond so abort triggers while in flight
    });
    const adapter = createOpenAICompatibleAdapter({
      baseURL,
      apiKey: "sk-test",
      defaultModel: "m1",
    });

    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 30);

    await expect(
      runStructured(adapter, {
        system: "s",
        prompt: "p",
        images: [],
        schema: Shape,
        schemaName: "s",
        signal: ctrl.signal,
      }),
    ).rejects.toMatchObject({ runner: "openai-compatible", kind: "aborted" });
  });

  it("never leaks the API key in errors, detail, cause, logs, or meta", async () => {
    const secretKey = "sk-live-ultra-secret-token-9999";
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const { baseURL } = await startServer((_req, res) => {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: {
              message: `Incorrect API key provided: ${secretKey}. Header was Authorization: Bearer ${secretKey}`,
            },
          }),
        );
      });

      const authAdapter = createOpenAICompatibleAdapter({
        baseURL,
        apiKey: secretKey,
        defaultModel: "m1",
      });

      const authErr = await runStructured(authAdapter, {
        system: "s",
        prompt: "p",
        images: [],
        schema: Shape,
        schemaName: "s",
      }).catch((e) => e);

      expect(authErr).toBeInstanceOf(RunnerError);
      expect(authErr.message).not.toContain(secretKey);
      expect(authErr.detail ?? "").not.toContain(secretKey);
      expect(inspect(authErr)).not.toContain(secretKey);

      const netAdapter = createOpenAICompatibleAdapter({
        baseURL,
        apiKey: secretKey,
        defaultModel: "m1",
        fetch: async () => {
          throw new Error(`request failed with header Bearer ${secretKey}`);
        },
      });

      const netErr = await runStructured(netAdapter, {
        system: "s",
        prompt: "p",
        images: [],
        schema: Shape,
        schemaName: "s",
      }).catch((e) => e);

      expect(netErr).toBeInstanceOf(RunnerError);
      expect(netErr.message).not.toContain(secretKey);
      expect(netErr.detail ?? "").not.toContain(secretKey);
      expect(inspect(netErr)).not.toContain(secretKey);

      const okServer = await startServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: '{"color":"ok","count":1}' } }] }));
      });
      const okAdapter = createOpenAICompatibleAdapter({
        baseURL: okServer.baseURL,
        apiKey: secretKey,
        defaultModel: "m1",
      });
      const okRes = await runStructured(okAdapter, {
        system: "s",
        prompt: "p",
        images: [],
        schema: Shape,
        schemaName: "s",
      });
      expect(JSON.stringify(okRes.meta)).not.toContain(secretKey);

      const logged = [...logSpy.mock.calls, ...errSpy.mock.calls, ...warnSpy.mock.calls].flat().join(" ");
      expect(logged).not.toContain(secretKey);
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
