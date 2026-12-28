// Image generation contract (D45). Codex is the first engine; others implement the same ImageGenerator.
import type { Locale } from "../locale.ts";
import type { ImageRatio } from "../prompt/ratio.ts";
import type { ImageInput } from "./types.ts";

export interface GenerateImageRequest {
  /** The prompt exactly as the app shows it. */
  prompt: string;
  /** Reference images in attachment order (@image_1 first). */
  images: ImageInput[];
  ratio: ImageRatio;
  /** Fresh empty directory; the generated image is written here. The caller deletes it. */
  workDir: string;
  signal: AbortSignal;
  /** Model in the engine's own naming; undefined = the engine's default. */
  model?: string;
  timeoutMs?: number;
  locale?: Locale;
}

export interface GeneratedImage {
  /** Image inside workDir. */
  path: string;
  /** The exact prompt sent, ratio sentence included. */
  sentPrompt: string;
  durationMs: number;
}

export interface ImageGenerator {
  /** Generates one image. Throws RunnerError on failure; never retries by itself. */
  generateImage(req: GenerateImageRequest): Promise<GeneratedImage>;
}
