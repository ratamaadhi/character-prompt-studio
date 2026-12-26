import { describe, expect, it } from "vitest";
import * as z from "zod";
import { isQuotaText, withQuotaKind } from "./quota.ts";
import { runStructured } from "./run-structured.ts";
import { RunnerError } from "./types.ts";

describe("quota errors", () => {
  it.each([
    "You've hit your usage limit. Upgrade to Plus to continue using Codex",
    "image generation failed: usage limit reached",
    "Individual quota reached",
    "You have exhausted your quota on this model.",
    "You've reached your quota limit. Resets 3:05 PM.",
    "Your image generation quota has been exceeded.",
    "You exceeded your current quota, please check your plan and billing details.",
    '{"code":"insufficient_quota"}',
  ])("recognises %s", (text) => { expect(isQuotaText(text)).toBe(true); });

  it.each(["disk quota exceeded", "Authentication required", "The model is overloaded", "context limit"])("leaves %s alone", (text) => {
    expect(isQuotaText(text)).toBe(false);
  });

  it("says when the quota returns, in both languages", () => {
    const error = withQuotaKind(new RunnerError("codex", "runner-failed", "Codex failed (exit 1).", { detail: "You've hit your usage limit. Try again at Dec 29th, 2026 3:05 PM." }));
    expect(error.kind).toBe("quota");
    expect(error.messageFor("id")).toContain("Terisi lagi: Dec 29th, 2026 3:05 PM.");
    expect(error.messageFor("en")).toContain("Resets: Dec 29th, 2026 3:05 PM.");
    expect(withQuotaKind(new RunnerError("codex", "runner-failed", "usage limit"), "image").messageFor("id")).toContain("membuat gambar");
  });

  it("does not relabel a refusal that mentions limits", () => {
    const refusal = new RunnerError("codex", "refused", "I cannot help with usage limit workarounds.");
    expect(withQuotaKind(refusal)).toBe(refusal);
  });

  it("stops at once when an agent answers with a quota notice instead of failing", async () => {
    let calls = 0;
    const run = runStructured(
      { id: "antigravity", invoke: async () => { calls++; return { output: "You've reached your quota limit. Resets 3:05 PM." }; } },
      { system: "", prompt: "", images: [], schema: z.strictObject({ ok: z.boolean() }), schemaName: "x" },
    );
    await expect(run).rejects.toMatchObject({ kind: "quota" });
    expect(calls).toBe(1);
  });
});
