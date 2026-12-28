import { describe, expect, it } from "vitest";
import type { ImagegenStatus } from "@/server/contract";
import { readiness, statedRatio } from "./imagegen";

const ready: ImagegenStatus = { enabled: true, engine: "codex", state: "ready", version: "0.175.0", checkedAt: "2026-12-13T00:00:00.000Z" };

describe("readiness", () => {
  it("hides the button for Motion, a switched-off feature, or an unknown status", () => {
    expect(readiness(ready, "motion")).toEqual({ show: false });
    expect(readiness({ ...ready, enabled: false }, "character")).toEqual({ show: false });
    expect(readiness(null, "character")).toEqual({ show: false });
  });

  it("is ready when Codex is ready and untested or passed", () => {
    expect(readiness(ready, "composer")).toEqual({ show: true, ready: true });
    expect(readiness({ ...ready, test: { passed: true, testedAt: "x" } }, "reverse")).toEqual({ show: true, ready: true });
  });

  it("disables with a reason when Codex is not ready or the test failed", () => {
    expect(readiness({ ...ready, state: "api-key", reason: "Login API key." }, "character")).toEqual({ show: true, ready: false, reason: "Image generation requires signing in with a paid ChatGPT account." });
    expect(readiness({ ...ready, state: "api-key" }, "character", "id")).toMatchObject({ ready: false, reason: expect.stringContaining("login ChatGPT berbayar") });
    expect(readiness({ ...ready, engine: "comfyui", state: "incomplete", reason: "ComfyUI is missing model files: a.safetensors." }, "character")).toMatchObject({ reason: "ComfyUI is missing model files: a.safetensors." });
    expect(readiness({ ...ready, test: { passed: false, reason: "Paket Free.", testedAt: "x" } }, "character")).toEqual({ show: true, ready: false, reason: "Paket Free." });
  });

  it("stays ready after a failed ComfyUI test, which may have been a passing problem", () => {
    expect(readiness({ ...ready, engine: "comfyui", test: { passed: false, testedAt: "x" } }, "character")).toEqual({ show: true, ready: true });
  });
});

it("reads the ratio each panel's prompt states", () => {
  const composer = { menu: "composer", images: [], preset: "matching", mapping: { identity: "@image_1" } } as const;
  expect(statedRatio({ ...composer, images: [] }, 0)).toBe("9:16");
  expect(statedRatio({ ...composer, images: [], ratio: "1:1" }, 2)).toBe("1:1");
  const character = { menu: "character", uploadId: "a", options: { ratio: "auto", sheetRatio: "3:2" } } as const;
  expect(statedRatio(character, 0)).toBeUndefined();
  expect(statedRatio(character, 1)).toBe("3:2");
  expect(statedRatio({ menu: "reverse", uploadId: "a", options: {} }, 0)).toBeUndefined();
});
