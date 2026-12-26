import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import * as z from "zod";
import { runStructured } from "./run-structured.ts";
import { RunnerError, type RunnerAdapter, type RunnerErrorKind, type Usage } from "./types.ts";

export const VisionTestSchema = z.strictObject({
  background_color: z.string(),
  shapes: z.array(
    z.strictObject({
      shape: z.string(),
      color: z.string(),
      position: z.enum(["left", "center", "right"]),
    }),
  ),
  description: z.string(),
});

export type VisionTestOutput = z.infer<typeof VisionTestSchema>;

export interface VisionTestResult {
  passed: boolean;
  reason?: string;
  errorKind?: RunnerErrorKind;
  /** Why the test could not finish; absent when the model answered wrongly. */
  error?: RunnerError;
  durationMs: number;
  usage?: Usage;
}

export interface VisionTestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

const FIXTURE_WIDTH = 512;
const FIXTURE_HEIGHT = 512;
const BLUE: readonly [number, number, number] = [30, 64, 175];
const RED: readonly [number, number, number] = [220, 38, 38];
const YELLOW: readonly [number, number, number] = [250, 204, 21];

const VISION_SYSTEM =
  "You are a precise visual analyzer. Inspect the attached image and report only what is visible. Do not use any tools.";

const VISION_PROMPT =
  "Look at the attached image (@image_1). Report its background color and every shape in it, " +
  "with each shape's color and horizontal position (left, center or right).";

/**
 * Generate the deterministic 512x512 vision test PNG (blue background, red circle on the left,
 * yellow square on the right) into `outPath`.
 */
export async function generateVisionFixturePng(outPath: string): Promise<void> {
  const raw = Buffer.alloc(FIXTURE_WIDTH * FIXTURE_HEIGHT * 3);
  for (let y = 0; y < FIXTURE_HEIGHT; y++) {
    for (let x = 0; x < FIXTURE_WIDTH; x++) {
      const dx = x - 150;
      const dy = y - 256;
      let rgb = BLUE;
      if (dx * dx + dy * dy <= 90 * 90) {
        rgb = RED;
      } else if (x >= 290 && x <= 450 && y >= 176 && y <= 336) {
        rgb = YELLOW;
      }
      const offset = (y * FIXTURE_WIDTH + x) * 3;
      raw[offset] = rgb[0];
      raw[offset + 1] = rgb[1];
      raw[offset + 2] = rgb[2];
    }
  }

  await sharp(raw, {
    raw: {
      width: FIXTURE_WIDTH,
      height: FIXTURE_HEIGHT,
      channels: 3,
    },
  })
    .png()
    .toFile(outPath);
}

/**
 * Run the vision capability test against an adapter (and optional model).
 * Never throws on runner errors; returns `{ passed: false, errorKind, reason, durationMs }`.
 */
export async function runVisionTest(
  adapter: RunnerAdapter,
  model?: string,
  options?: VisionTestOptions,
): Promise<VisionTestResult> {
  const started = Date.now();
  const tempDir = await mkdtemp(join(tmpdir(), "prompt-studio-vision-"));
  const fixturePath = join(tempDir, "vision-fixture.png");

  try {
    await generateVisionFixturePng(fixturePath);

    const structured = await runStructured(adapter, {
      ...(model === undefined ? {} : { model }),
      system: VISION_SYSTEM,
      prompt: VISION_PROMPT,
      images: [{ path: fixturePath, mimeType: "image/png" }],
      schema: VisionTestSchema,
      schemaName: "vision_test",
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });

    const failures = checkVisionAnswer(structured.data);
    if (failures.length > 0) {
      return {
        passed: false,
        reason: failures.join("; "),
        durationMs: Date.now() - started,
        ...(structured.usage ? { usage: structured.usage } : {}),
      };
    }

    return {
      passed: true,
      durationMs: Date.now() - started,
      ...(structured.usage ? { usage: structured.usage } : {}),
    };
  } catch (err) {
    if (err instanceof RunnerError) {
      return {
        passed: false,
        errorKind: err.kind,
        error: err,
        reason: `${err.kind}: ${err.message}`,
        durationMs: Date.now() - started,
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    return {
      passed: false,
      errorKind: "runner-failed",
      reason: `runner-failed: ${message}`,
      durationMs: Date.now() - started,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function checkVisionAnswer(data: VisionTestOutput): string[] {
  const errors: string[] = [];
  const has = (shape: string, color: string, pos: "left" | "center" | "right") =>
    data.shapes.some(
      (s) =>
        new RegExp(shape, "i").test(s.shape) &&
        new RegExp(color, "i").test(s.color) &&
        s.position === pos,
    );

  if (!/blue/i.test(data.background_color)) {
    errors.push("background is not blue");
  }
  if (!has("circle", "red", "left")) {
    errors.push("no red circle on the left");
  }
  if (!has("square|rect", "yellow", "right")) {
    errors.push("no yellow square on the right");
  }

  return errors;
}
