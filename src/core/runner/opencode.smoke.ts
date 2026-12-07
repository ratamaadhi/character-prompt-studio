import { fileURLToPath } from "node:url";
import * as z from "zod";
import { createOpenCodeAdapter } from "./opencode.ts";
import { runStructured } from "./run-structured.ts";

const SmokeSchema = z.object({
  background_color: z.string(),
  shapes: z.array(
    z.object({
      shape: z.string(),
      color: z.string(),
      position: z.enum(["left", "center", "right"]),
    }),
  ),
  description: z.string(),
});

const fixturePath = fileURLToPath(new URL("../../../spike/fixture.png", import.meta.url));
const model = process.env.PROMPT_STUDIO_OPENCODE_MODEL ?? "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b";

const adapter = createOpenCodeAdapter();
const result = await runStructured(adapter, {
  model,
  system: "You describe images. Reply with JSON only.",
  prompt:
    "Look at the attached image. Report its background color and every shape in it, " +
    "with each shape's color and horizontal position (left, center or right).",
  images: [{ path: fixturePath, mimeType: "image/png" }],
  schema: SmokeSchema,
  schemaName: "image_report",
});

console.log(
  JSON.stringify(
    {
      runner: adapter.id,
      requestedModel: model,
      model: result.model,
      attempts: result.attempts,
      durationMs: result.durationMs,
      usage: result.usage,
      data: result.data,
    },
    null,
    2,
  ),
);
