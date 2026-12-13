/** Manual network smoke: node --experimental-strip-types src/core/media/url-import.smoke.ts */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, type BinaryOptions } from "./ytdlp-binary.ts";
import { downloadItem, inspectUrl } from "./url-import.ts";
import { extractFrameGrid, probeVideo } from "./frames.ts";

const urls = [
  ["Instagram reel", "https://www.instagram.com/p/Dgop_UITnEn/"],
  ["TikTok", "https://www.tiktok.com/@finaziia/video/7693474074978225428"],
  ["Pinterest video", "https://id.pinterest.com/pin/1008313804096898259/"],
  ["Facebook reel", "https://www.facebook.com/reel/1140189465602979"],
  ["Instagram carousel", "https://www.instagram.com/p/DUf0DYTE9QE/"],
  ["Instagram photo", "https://www.instagram.com/p/Df9g_OoOAQ5/"],
  ["Pinterest image", "https://id.pinterest.com/pin/1047368457101846849/"],
] as const;
const dir = await mkdtemp(join(tmpdir(), "prompt-studio-url-smoke-"));
const options: BinaryOptions = { dir };
try {
  await install(options);
  for (const [name, url] of urls) {
    try {
      const { items } = await inspectUrl(url, options);
      const item = items[0];
      if (!item) throw new Error("No items");
      const result = await downloadItem(url, item, dir, options);
      const probe = item.kind === "video" ? await probeVideo(result.path) : undefined;
      // The analysis grid is what the bundled ffmpeg must decode; PROMPT_STUDIO_FFMPEG_DIR selects it.
      if (probe) await extractFrameGrid(result.path, dir);
      console.log(`${name}: OK ${items.length} item(s), ${result.mimeType}${probe ? `, ${probe.duration}s, grid OK` : ""}`);
      await rm(result.path, { force: true });
    } catch (err) { console.log(`${name}: FAILED ${err instanceof Error ? err.message : String(err)}`); }
  }
} finally { await rm(dir, { recursive: true, force: true }); }
