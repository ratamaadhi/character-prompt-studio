import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RunnerError, type InvokeRequest, type InvokeResult, type RunnerAdapter } from "./types.ts";
import { generateVisionFixturePng, runVisionTest } from "./vision-test.ts";

function fakeAdapter(
  outputs: Array<InvokeResult | Error>,
  onInvoke?: (req: InvokeRequest) => Promise<void> | void,
): RunnerAdapter & { calls: InvokeRequest[] } {
  const calls: InvokeRequest[] = [];
  return {
    id: "claude-code",
    calls,
    async invoke(req) {
      calls.push(req);
      if (onInvoke) await onInvoke(req);
      const next = outputs.shift();
      if (!next) throw new Error("no more fake outputs");
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

describe("generateVisionFixturePng", () => {
  let workDir: string;

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "prompt-studio-vision-fixture-"));
  });

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("writes a 512x512 PNG with blue background, red circle on left, yellow square on right", async () => {
    const outPath = join(workDir, "fixture.png");
    await generateVisionFixturePng(outPath);

    const { data, info } = await sharp(outPath).raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(512);
    expect(info.height).toBe(512);
    expect(info.channels).toBe(3);

    const pixelAt = (x: number, y: number) => {
      const idx = (y * 512 + x) * 3;
      return [data[idx], data[idx + 1], data[idx + 2]];
    };

    expect(pixelAt(0, 0)).toEqual([30, 64, 175]); // blue background
    expect(pixelAt(150, 256)).toEqual([220, 38, 38]); // red circle center
    expect(pixelAt(370, 256)).toEqual([250, 204, 21]); // yellow square center
  });
});

describe("runVisionTest", () => {
  it("passes when the model identifies the blue background, red left circle, and yellow right square", async () => {
    let seenImagePath = "";
    const adapter = fakeAdapter(
      [
        {
          output: {
            background_color: "dark blue",
            shapes: [
              { shape: "circle", color: "red", position: "left" },
              { shape: "square", color: "yellow", position: "right" },
            ],
            description: "A blue canvas with a red circle on the left and a yellow square on the right.",
          },
          usage: { inputTokens: 120, outputTokens: 45 },
        },
      ],
      async (req) => {
        expect(req.model).toBe("sonnet");
        expect(req.images).toHaveLength(1);
        expect(req.images[0]?.mimeType).toBe("image/png");
        seenImagePath = req.images[0]!.path;
        await access(seenImagePath);
      },
    );

    const result = await runVisionTest(adapter, "sonnet");
    expect(result.passed).toBe(true);
    expect(result.errorKind).toBeUndefined();
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);

    // Temp fixture should be cleaned up after runVisionTest finishes.
    await expect(access(seenImagePath)).rejects.toThrow();
  });

  it("fails with a clear reason when the model describes the wrong colors or positions", async () => {
    const adapter = fakeAdapter([
      {
        output: {
          background_color: "green",
          shapes: [
            { shape: "circle", color: "red", position: "right" },
            { shape: "triangle", color: "yellow", position: "left" },
          ],
          description: "Wrong description.",
        },
        usage: { inputTokens: 80, outputTokens: 30 },
      },
    ]);

    const result = await runVisionTest(adapter);
    expect(result.passed).toBe(false);
    expect(result.errorKind).toBeUndefined();
    expect(result.reason).toContain("background is not blue");
    expect(result.reason).toContain("no red circle on the left");
    expect(result.reason).toContain("no yellow square on the right");
    expect(result.usage).toEqual({ inputTokens: 80, outputTokens: 30 });
  });

  it("returns passed:false with errorKind instead of throwing on RunnerError or invalid JSON", async () => {
    const authAdapter = fakeAdapter([new RunnerError("claude-code", "auth", "CLI not logged in")]);
    const authRes = await runVisionTest(authAdapter);
    expect(authRes.passed).toBe(false);
    expect(authRes.errorKind).toBe("auth");
    expect(authRes.reason).toContain("auth");
    expect(authRes.durationMs).toBeGreaterThanOrEqual(0);

    const badJsonAdapter = fakeAdapter([{ output: "not json" }, { output: "still not json" }]);
    const badJsonRes = await runVisionTest(badJsonAdapter);
    expect(badJsonRes.passed).toBe(false);
    expect(badJsonRes.errorKind).toBe("invalid-output");
    expect(badJsonRes.reason).toContain("invalid-output");
  });
});
