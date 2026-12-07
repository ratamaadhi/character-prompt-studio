// Real-CLI smoke test. Usage: node src/core/runner/claude-code.smoke.ts [model]   (default: haiku)
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { createClaudeCodeAdapter } from "./claude-code.ts";
import { runStructured } from "./run-structured.ts";

const result = await runStructured(createClaudeCodeAdapter(), {
  model: process.argv[2] ?? "haiku",
  system: "You analyze reference images and answer with structured data.",
  prompt: "Report the background color of @image_1 and every shape in it, with color and horizontal position.",
  images: [{ path: fileURLToPath(new URL("../../../spike/fixture.png", import.meta.url)), mimeType: "image/png" }],
  schema: z.object({
    background_color: z.string(),
    shapes: z.array(z.object({ shape: z.string(), color: z.string(), position: z.enum(["left", "center", "right"]) })),
  }),
  schemaName: "shapes",
});

const { rawOutput: _raw, ...printable } = result;
console.log(JSON.stringify(printable, null, 2));
