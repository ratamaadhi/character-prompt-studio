import { describe, expect, it } from "vitest";
import * as z from "zod";
import { extractJson } from "./json.ts";
import { runStructured, toStrictJsonSchema } from "./run-structured.ts";
import { RunnerError, type InvokeRequest, type InvokeResult, type RunnerAdapter } from "./types.ts";

const Shape = z.object({ color: z.string(), count: z.number() });

function fakeAdapter(outputs: Array<InvokeResult | Error>): RunnerAdapter & { calls: InvokeRequest[] } {
  const calls: InvokeRequest[] = [];
  return {
    id: "openai-compatible",
    calls,
    async invoke(req) {
      calls.push(req);
      const next = outputs.shift();
      if (!next) throw new Error("no more fake outputs");
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

const base = { system: "sys", prompt: "describe", images: [], schema: Shape, schemaName: "shape" };

describe("extractJson", () => {
  it("handles objects, bare JSON, fences and embedded prose", () => {
    expect(extractJson({ a: 1 })).toEqual({ a: 1 });
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":{"b":"}"}} done')).toEqual({ a: { b: "}" } });
    expect(extractJson("no json here")).toBeUndefined();
  });
});

describe("toStrictJsonSchema", () => {
  it("accepts strict objects and rejects optional fields", () => {
    expect(toStrictJsonSchema(Shape)).toMatchObject({ additionalProperties: false, required: ["color", "count"] });
    expect(() => toStrictJsonSchema(z.object({ a: z.string().optional() }))).toThrow(/optional/);
  });
});

describe("runStructured", () => {
  it("returns parsed data on the first valid answer", async () => {
    const adapter = fakeAdapter([{ output: '{"color":"red","count":2}', usage: { inputTokens: 10, outputTokens: 3 } }]);
    const res = await runStructured(adapter, base);
    expect(res.data).toEqual({ color: "red", count: 2 });
    expect(res.attempts).toBe(1);
    expect(res.usage).toEqual({ inputTokens: 10, outputTokens: 3 });
    expect(adapter.calls[0]!.prompt).toContain('"additionalProperties":false');
  });

  it("retries once with the validation error, summing usage", async () => {
    const adapter = fakeAdapter([
      { output: '{"color":"red"}', usage: { inputTokens: 10 } },
      { output: { color: "red", count: 1 }, usage: { inputTokens: 12 } },
    ]);
    const res = await runStructured(adapter, base);
    expect(res.attempts).toBe(2);
    expect(res.usage).toEqual({ inputTokens: 22 });
    expect(adapter.calls[1]!.prompt).toContain("previous answer was rejected");
    expect(adapter.calls[1]!.workDir).not.toBe(adapter.calls[0]!.workDir);
  });

  it("fails with invalid-output after two bad answers", async () => {
    const adapter = fakeAdapter([{ output: "nope" }, { output: "still nope" }]);
    await expect(runStructured(adapter, base)).rejects.toMatchObject({ kind: "invalid-output" });
  });

  it("does not retry runner failures", async () => {
    const adapter = fakeAdapter([new RunnerError("openai-compatible", "auth", "bad key")]);
    await expect(runStructured(adapter, base)).rejects.toMatchObject({ kind: "auth" });
    expect(adapter.calls).toHaveLength(1);
  });

  it("maps a timeout to kind timeout", async () => {
    const adapter: RunnerAdapter = {
      id: "codex",
      invoke: (req) =>
        new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(req.signal.reason))),
    };
    await expect(runStructured(adapter, { ...base, timeoutMs: 20 })).rejects.toMatchObject({ kind: "timeout" });
  });

  it("maps a user cancel to kind aborted", async () => {
    const ctrl = new AbortController();
    const adapter: RunnerAdapter = {
      id: "codex",
      invoke: (req) => {
        setTimeout(() => ctrl.abort(), 5);
        return new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(req.signal.reason)));
      },
    };
    await expect(runStructured(adapter, { ...base, signal: ctrl.signal })).rejects.toMatchObject({ kind: "aborted" });
  });
});
