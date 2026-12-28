import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeComfy } from "./comfyui.fake.ts";
import { kleinSize, pickKleinFile } from "./comfyui-klein.ts";
import { comfyAddress, comfyAvailability, createComfyImageGenerator } from "./comfyui.ts";
import type { GenerateImageRequest } from "./imagegen.ts";
import type { ImageInput } from "./types.ts";

let workDir: string;
let comfy: Awaited<ReturnType<typeof fakeComfy>>;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), "comfyui-test-"));
  comfy = await fakeComfy();
});
afterEach(async () => {
  await comfy.close();
  await rm(workDir, { recursive: true, force: true });
});

async function photo(name: string, width = 300, height = 200): Promise<ImageInput> {
  const path = join(workDir, name);
  await sharp({ create: { width, height, channels: 3, background: { r: name.length * 9, g: 40, b: 90 } } }).jpeg().toFile(path);
  return { path, mimeType: "image/jpeg" };
}
const generate = (over: Partial<GenerateImageRequest> = {}) =>
  createComfyImageGenerator({ url: `${comfy.url}/`, pollMs: 5 }).generateImage({ prompt: "A raw vertical 9:16 photo.", images: [], ratio: "auto", workDir, signal: new AbortController().signal, locale: "en", ...over });
const sentGraph = () => comfy.state.prompts.at(-1)!.graph;

describe("ComfyUI image generation", () => {
  it("sends the prompt unchanged with its photos in order and stores the result", async () => {
    const images = [await photo("one.jpg"), await photo("second.jpg"), await photo("the-third.jpg")];
    const result = await generate({ images });

    expect(result.sentPrompt).toBe("A raw vertical 9:16 photo.");
    expect(await readFile(result.path)).toEqual(comfy.state.image);
    expect(comfy.state.viewed).toEqual(["?filename=result.png&subfolder=&type=temp"]);

    const graph = sentGraph();
    expect(graph.prompt!.inputs.text).toBe("A raw vertical 9:16 photo.");
    expect(graph.model!.inputs.unet_name).toBe("flux-2-klein-4b.safetensors");
    expect(graph.clip!.inputs.clip_name).toBe("qwen_3_4b_fp4_flux2.safetensors");
    expect(graph.vae!.inputs.vae_name).toBe("flux2-vae.safetensors");
    expect(graph.canvas!.inputs).toMatchObject({ width: 768, height: 1360 });
    // The file name tells nothing about the user's photo.
    expect(comfy.state.uploads.map((x) => x.subfolder)).toEqual(Array(3).fill("prompt-studio"));
    expect(comfy.state.uploads.every((x) => /^[0-9a-f]{32}\.jpg$/.test(x.name) && x.type === "image/jpeg")).toBe(true);
    expect([1, 2, 3].map((n) => graph[`photo_${n}`]!.inputs.image)).toEqual(comfy.state.uploads.map((x) => `prompt-studio/${x.name}`));
    expect(graph.positive_1!.inputs.conditioning).toEqual(["prompt", 0]);
    expect(graph.positive_3!.inputs.conditioning).toEqual(["positive_2", 0]);
    expect(graph.guider!.inputs).toMatchObject({ positive: ["positive_3", 0], negative: ["negative_3", 0] });
  });

  it("generates without photos, with a new seed each time", async () => {
    await generate();
    await generate();
    const [first, second] = comfy.state.prompts.map((x) => x.graph);
    expect(Object.values(first!).some((node) => node.class_type === "ReferenceLatent" || node.class_type === "LoadImage")).toBe(false);
    expect(first!.guider!.inputs).toMatchObject({ positive: ["prompt", 0], negative: ["empty_prompt", 0] });
    expect(first!.noise!.inputs.noise_seed).not.toBe(second!.noise!.inputs.noise_seed);
  });

  it("takes the shape from the chosen ratio, then the prompt, then the first photo", async () => {
    const size = () => [sentGraph().canvas!.inputs.width, sentGraph().canvas!.inputs.height];
    await generate({ ratio: "16:9" });
    expect(sentGraph().prompt!.inputs.text).toBe("Horizontal 16:9 frame.\nA raw vertical 9:16 photo.");
    expect(size()).toEqual([1360, 768]);
    await generate({ prompt: "Edit this.", images: [await photo("wide.jpg", 300, 200)] });
    expect(size()).toEqual([1248, 832]);
    expect(size()).toEqual([sentGraph().steps!.inputs.width, sentGraph().steps!.inputs.height]);
    await generate({ prompt: "A red cup." });
    expect(size()).toEqual([1024, 1024]);
  });

  it("refuses more photos than the workflow takes, before sending any", async () => {
    const images = await Promise.all(["1", "22", "333", "4444", "55555"].map((name) => photo(`${name}.jpg`)));
    await expect(generate({ images })).rejects.toMatchObject({ kind: "runner-failed", message: "This prompt uses 5 photos, but the built-in ComfyUI workflow accepts at most 4." });
    expect(comfy.state.uploads).toEqual([]);
  });

  it("names the missing model files, before sending any photo", async () => {
    comfy.state.files.VAELoader!.vae_name = ["ae.safetensors"];
    await expect(generate({ images: [await photo("one.jpg")] })).rejects.toMatchObject({ message: "ComfyUI is missing model files: models/vae/flux2-vae.safetensors." });
    expect(comfy.state.uploads).toEqual([]);
  });

  it("interrupts its own request when cancelled while running", async () => {
    comfy.state.mode = "hold";
    const controller = new AbortController();
    const result = generate({ signal: controller.signal });
    result.catch(() => {});
    await vi.waitFor(() => expect(comfy.state.prompts).toHaveLength(1));
    controller.abort();
    await expect(result).rejects.toMatchObject({ kind: "aborted" });
    expect(comfy.state.interrupted).toEqual([comfy.state.prompts[0]!.id]);
  });

  it("leaves the queue when cancelled while waiting, without interrupting other work", async () => {
    comfy.state.mode = "wait";
    const controller = new AbortController();
    const result = generate({ signal: controller.signal });
    result.catch(() => {});
    await vi.waitFor(() => expect(comfy.state.pending).toHaveLength(1));
    controller.abort();
    await expect(result).rejects.toMatchObject({ kind: "aborted" });
    expect(comfy.state).toMatchObject({ pending: [], interrupted: [], running: ["someone-else"] });
  });

  it("stops its request when time runs out", async () => {
    comfy.state.mode = "hold";
    await expect(generate({ timeoutMs: 300 })).rejects.toMatchObject({ kind: "timeout" });
    expect(comfy.state.interrupted).toEqual(comfy.state.prompts.map((x) => x.id));
  });

  it("says so when ComfyUI no longer has the request", async () => {
    comfy.state.mode = "wait";
    const result = generate();
    result.catch(() => {});
    await vi.waitFor(() => expect(comfy.state.pending).toHaveLength(1));
    comfy.state.pending = [];
    await expect(result).rejects.toMatchObject({ kind: "runner-failed", message: expect.stringContaining("no longer has this request") });
  });

  it.each([
    [{ exception_type: "torch.OutOfMemoryError", exception_message: "Allocation on device" }, "ran out of GPU memory"],
    [{ exception_type: "ValueError", exception_message: "bad shape\n" }, "ComfyUI failed: bad shape"],
  ])("explains a failed run", async (error, message) => {
    comfy.state.history = { status: { status_str: "error", messages: [["execution_start", {}], ["execution_error", error]] }, outputs: {} };
    await expect(generate()).rejects.toMatchObject({ kind: "runner-failed", message: expect.stringContaining(message) });
  });

  it("passes on why ComfyUI turned the workflow down", async () => {
    comfy.state.rejectPrompt = { error: { message: "Prompt outputs failed validation" }, node_errors: { model: { errors: [{ message: "Value not in list", details: "unet_name" }] } } };
    await expect(generate()).rejects.toMatchObject({ kind: "runner-failed", message: "ComfyUI: Value not in list: unet_name" });
  });
});

describe("ComfyUI availability", () => {
  it("is ready with the workflow's files and nodes", async () => {
    expect(await comfyAvailability({ url: comfy.url })).toEqual({ state: "ready", version: "0.3.60" });
  });

  it("lists what is missing", async () => {
    comfy.state.files.UNETLoader!.unet_name = ["flux-2-klein-base-4b.safetensors"];
    comfy.state.missingNodes = ["Flux2Scheduler"];
    expect(await comfyAvailability({ url: comfy.url, locale: "en" })).toEqual({
      state: "incomplete", version: "0.3.60",
      reason: "ComfyUI is missing model files: models/diffusion_models/flux-2-klein-4b.safetensors. ComfyUI needs an update; it lacks these nodes: Flux2Scheduler.",
    });
  });

  it("is unreachable when nothing answers, or something else does", async () => {
    const other = createServer((_, response) => response.end("<html>")).listen(0, "127.0.0.1");
    await new Promise((resolve) => other.once("listening", resolve));
    const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    expect(await comfyAvailability({ url, locale: "en" })).toMatchObject({ state: "unreachable" });
    await new Promise((resolve) => { other.close(resolve); other.closeAllConnections(); });
    expect(await comfyAvailability({ url, locale: "en" })).toMatchObject({ state: "unreachable" });
  });

  it("does not follow a redirect to another address", async () => {
    const other = createServer((request, response) => response.writeHead(307, { location: comfy.url + request.url }).end()).listen(0, "127.0.0.1");
    await new Promise((resolve) => other.once("listening", resolve));
    expect(await comfyAvailability({ url: `http://127.0.0.1:${(other.address() as AddressInfo).port}` })).toMatchObject({ state: "unreachable" });
    await new Promise((resolve) => { other.close(resolve); other.closeAllConnections(); });
  });
});

it("completes a typed address and refuses what cannot be one", () => {
  expect(comfyAddress(" 127.0.0.1:8188 ")).toBe("http://127.0.0.1:8188");
  expect(comfyAddress("mypc:8188")).toBe("http://mypc:8188");
  expect(comfyAddress("https://pc.example/comfy/?x=1#a")).toBe("https://pc.example/comfy");
  for (const text of ["", "file:///etc", "ftp://pc", "http://user:secret@pc:8188", "not an address"]) expect(comfyAddress(text)).toBeUndefined();
});

describe("Klein workflow", () => {
  it("prefers published file names, also in subfolders", () => {
    expect(pickKleinFile("vae", ["flux2-vae_small.safetensors", "flux\\flux2-vae.safetensors"])).toBe("flux\\flux2-vae.safetensors");
    expect(pickKleinFile("diffusion", ["my-flux2-klein-4b-q8.safetensors"])).toBe("my-flux2-klein-4b-q8.safetensors");
    expect(pickKleinFile("textEncoder", ["qwen3.5_9b.safetensors", "qwen3-vl_4b.safetensors"])).toBeUndefined();
  });

  it("keeps about one megapixel in multiples of 16", () => {
    for (const aspect of [0.05, 9 / 16, 1, 3 / 2, 21 / 9]) {
      const { width, height } = kleinSize(aspect);
      expect([width % 16, height % 16]).toEqual([0, 0]);
      expect(Math.abs((width * height) / 1024 ** 2 - 1)).toBeLessThan(0.03);
    }
  });
});
