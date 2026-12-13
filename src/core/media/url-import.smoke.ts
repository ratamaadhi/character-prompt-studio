/** Manual network smoke: node --experimental-strip-types src/core/media/url-import.smoke.ts */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, type BinaryOptions } from "./ytdlp-binary.ts";
import { downloadItem, inspectUrl } from "./url-import.ts";
import { cutClip, extractFrame, listKeyframes, probeVideo } from "./frames.ts";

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
      let clip = "";
      if (probe) {
        // Exercise the clip and frame paths with whichever ffmpeg PROMPT_STUDIO_FFMPEG_DIR selects.
        const keyframes = await listKeyframes(result.path);
        const start = keyframes[1] ?? 0;
        await cutClip(result.path, start, join(dir, "clip.mp4"));
        await extractFrame(result.path, probe.duration / 2, join(dir, "frame.jpg"));
        clip = `, ${keyframes.length} keyframes, clip from ${start}s = ${(await probeVideo(join(dir, "clip.mp4"))).duration}s, frame OK`;
      }
      console.log(`${name}: OK ${items.length} item(s), ${result.mimeType}${probe ? `, ${probe.duration}s` : ""}${clip}`);
      await rm(result.path, { force: true });
    } catch (err) { console.log(`${name}: FAILED ${err instanceof Error ? err.message : String(err)}`); }
  }
} finally { await rm(dir, { recursive: true, force: true }); }
