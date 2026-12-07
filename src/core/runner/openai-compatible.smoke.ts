import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { createOpenAICompatibleAdapter } from "./openai-compatible.ts";
import { runStructured } from "./run-structured.ts";

function loadEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  try {
    const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
    for (const line of readFileSync(envPath, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]!]) {
        env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
      }
    }
  } catch {}
  return env;
}

const env = loadEnv();
const baseURL = env.PROMPT_STUDIO_API_BASE_URL ?? "";
const defaultModel = env.PROMPT_STUDIO_API_MODEL ?? "";
const apiKey = env.PROMPT_STUDIO_API_KEY ?? "";

if (!baseURL || !defaultModel || !apiKey) {
  console.error("Missing PROMPT_STUDIO_API_BASE_URL / _MODEL / _KEY");
  process.exit(2);
}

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

const adapter = createOpenAICompatibleAdapter({
  baseURL,
  apiKey,
  defaultModel,
});

const result = await runStructured(adapter, {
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
      baseURL: baseURL.replace(/\/+$/, ""),
      requestedModel: defaultModel,
      model: result.model,
      meta: result.meta,
      attempts: result.attempts,
      durationMs: result.durationMs,
      usage: result.usage,
      data: result.data,
    },
    null,
    2,
  ),
);
