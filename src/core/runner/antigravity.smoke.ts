import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { createAntigravityAdapter } from "./antigravity.ts";
import { runStructured } from "./run-structured.ts";

const fixturePath = resolve(fileURLToPath(new URL("../../../spike/fixture.png", import.meta.url)));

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

const adapter = createAntigravityAdapter();

const result = await runStructured(adapter, {
  model: "gemini-4-hydrogen-low",
  system: "You are a precise image analyzer. Follow instructions strictly and never use any tools.",
  prompt:
    "Look at the attached image. Report its background color and every shape in it, with each shape's color and horizontal position (left, center, or right).",
  images: [{ path: fixturePath, mimeType: "image/png" }],
  schema: SmokeSchema,
  schemaName: "smoke_fixture",
});

console.log(JSON.stringify(result, null, 2));
