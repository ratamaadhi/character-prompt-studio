// The workflow the app ships for ComfyUI (D45): FLUX.2 Klein 4B, distilled to four steps, with built-in nodes only.

export interface ComfyNode {
  class_type: string;
  inputs: Record<string, unknown>;
}
/** A workflow in ComfyUI's API format, by node id. */
export type ComfyGraph = Record<string, ComfyNode>;

export const KLEIN_MAX_IMAGES = 4;
export const KLEIN_OUTPUT_NODE = "output";

/** The model files the workflow loads: which node lists them, and the names they are published under. */
export const KLEIN_FILES = {
  diffusion: {
    node: "UNETLoader",
    input: "unet_name",
    folder: "models/diffusion_models",
    published: ["flux-2-klein-4b.safetensors", "flux-2-klein-4b-fp8.safetensors"],
    // The base model is not distilled: four steps leave it unfinished.
    pattern: /^(?!.*base).*flux.?2.*klein.*4b/i,
  },
  textEncoder: {
    node: "CLIPLoader",
    input: "clip_name",
    folder: "models/text_encoders",
    published: ["qwen_3_4b.safetensors", "qwen_3_4b_fp4_flux2.safetensors"],
    pattern: /^(?!.*vl).*qwen.?3_4b/i,
  },
  vae: {
    node: "VAELoader",
    input: "vae_name",
    folder: "models/vae",
    published: ["flux2-vae.safetensors"],
    pattern: /flux.?2.*vae/i,
  },
} as const;
export type KleinFile = keyof typeof KLEIN_FILES;
export type KleinFiles = Record<KleinFile, string>;

/** The installed file to load: a published name first, then one that looks like it. */
export function pickKleinFile(file: KleinFile, installed: string[]): string | undefined {
  const { published, pattern } = KLEIN_FILES[file];
  // ComfyUI lists files in subfolders with their path.
  const name = (path: string) => path.split(/[\\/]/).at(-1)!;
  for (const wanted of published) {
    const found = installed.find((path) => name(path) === wanted);
    if (found) return found;
  }
  return installed.find((path) => pattern.test(name(path)));
}

export interface KleinInput {
  files: KleinFiles;
  prompt: string;
  /** Uploaded photos as LoadImage names them, @image_1 first. */
  images: string[];
  width: number;
  height: number;
  /** ComfyUI answers a repeated seed from its cache, so each request needs its own. */
  seed: number;
}

export function kleinGraph({ files, prompt, images, width, height, seed }: KleinInput): ComfyGraph {
  const node = (class_type: string, inputs: Record<string, unknown>): ComfyNode => ({ class_type, inputs });
  const graph: ComfyGraph = {
    model: node("UNETLoader", { unet_name: files.diffusion, weight_dtype: "default" }),
    clip: node("CLIPLoader", { clip_name: files.textEncoder, type: "flux2", device: "default" }),
    vae: node("VAELoader", { vae_name: files.vae }),
    prompt: node("CLIPTextEncode", { clip: ["clip", 0], text: prompt }),
    empty_prompt: node("ConditioningZeroOut", { conditioning: ["prompt", 0] }),
  };
  let positive = "prompt";
  let negative = "empty_prompt";
  images.forEach((image, index) => {
    const id = (name: string) => `${name}_${index + 1}`;
    graph[id("photo")] = node("LoadImage", { image });
    graph[id("scaled")] = node("ImageScaleToTotalPixels", { image: [id("photo"), 0], upscale_method: "lanczos", megapixels: 1, resolution_steps: 16 });
    graph[id("latent")] = node("VAEEncode", { pixels: [id("scaled"), 0], vae: ["vae", 0] });
    graph[id("positive")] = node("ReferenceLatent", { conditioning: [positive, 0], latent: [id("latent"), 0] });
    graph[id("negative")] = node("ReferenceLatent", { conditioning: [negative, 0], latent: [id("latent"), 0] });
    positive = id("positive");
    negative = id("negative");
  });
  return {
    ...graph,
    guider: node("CFGGuider", { model: ["model", 0], positive: [positive, 0], negative: [negative, 0], cfg: 1 }),
    noise: node("RandomNoise", { noise_seed: seed }),
    sampler: node("KSamplerSelect", { sampler_name: "euler" }),
    steps: node("Flux2Scheduler", { steps: 4, width, height }),
    canvas: node("EmptyFlux2LatentImage", { width, height, batch_size: 1 }),
    sampled: node("SamplerCustomAdvanced", { noise: ["noise", 0], guider: ["guider", 0], sampler: ["sampler", 0], sigmas: ["steps", 0], latent_image: ["canvas", 0] }),
    decoded: node("VAEDecode", { samples: ["sampled", 0], vae: ["vae", 0] }),
    // Preview keeps the result in ComfyUI's temporary folder; the app stores its own copy.
    [KLEIN_OUTPUT_NODE]: node("PreviewImage", { images: ["decoded", 0] }),
  };
}

const PIXELS = 1024 * 1024;
const MULTIPLE = 16;

/** About one megapixel in the given shape, in the steps the model needs. */
export function kleinSize(aspect: number): { width: number; height: number } {
  const shape = Math.min(3, Math.max(1 / 3, aspect));
  const side = (length: number) => Math.round(length / MULTIPLE) * MULTIPLE;
  return { width: side(Math.sqrt(PIXELS * shape)), height: side(Math.sqrt(PIXELS / shape)) };
}
