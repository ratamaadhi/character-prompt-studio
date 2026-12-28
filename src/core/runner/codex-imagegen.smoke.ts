// Real-CLI smoke test; uses one image from the Codex usage limit.
// Usage: node src/core/runner/codex-imagegen.smoke.ts [ratio]   (default: auto)
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { IMAGE_RATIOS, type ImageRatio } from "../prompt/ratio.ts";
import { createCodexImageGenerator, imagegenAvailability } from "./codex-imagegen.ts";

const ratio = (process.argv[2] ?? "auto") as ImageRatio;
if (!IMAGE_RATIOS.includes(ratio)) throw new Error(`Ratio must be one of ${IMAGE_RATIOS.join(", ")}.`);

console.log(JSON.stringify(await imagegenAvailability()));

const workDir = await mkdtemp(join(tmpdir(), "codex-imagegen-smoke-"));
try {
  const result = await createCodexImageGenerator().generateImage({
    prompt: "Redraw the shapes from @image_1 as glossy ceramic objects on a plain white table, soft daylight.",
    images: [{ path: fileURLToPath(new URL("../../../spike/fixture.png", import.meta.url)), mimeType: "image/png" }],
    ratio,
    workDir,
    signal: new AbortController().signal,
  });
  const out = join(tmpdir(), `codex-imagegen-smoke-${Date.now()}.png`);
  await copyFile(result.path, out);
  console.log(JSON.stringify({ ...result, path: out }, null, 2));
} finally {
  await rm(workDir, { recursive: true, force: true });
}
