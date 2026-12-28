// Image generation on the user's own ComfyUI (D45), over its HTTP API.
//
// One request: upload the photos, queue the workflow, read the history until it is done, download the
// result. ComfyUI has no way to delete an upload, so photos are named after their content: sending the
// same photo again replaces the file instead of adding one.
import { createHash, randomInt, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { translate, type Locale } from "../locale.ts";
import { promptWithRatio, statedAspect } from "../prompt/ratio.ts";
import { KLEIN_FILES, KLEIN_MAX_IMAGES, KLEIN_OUTPUT_NODE, kleinGraph, kleinSize, pickKleinFile, type ComfyGraph, type KleinFile, type KleinFiles } from "./comfyui-klein.ts";
import { availabilityReason, type ImagegenAvailability } from "./imagegen-availability.ts";
import type { GeneratedImage, GenerateImageRequest, ImageGenerator } from "./imagegen.ts";
import { RunnerError, type ImageInput, type RunnerErrorKind } from "./types.ts";

/** Loading the models from disk and waiting behind the user's own ComfyUI work both count. */
const DEFAULT_TIMEOUT_MS = 15 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const STOP_TIMEOUT_MS = 5_000;
const POLL_MS = 1_000;
/** ComfyUI can stop answering for a moment while it loads a model. */
const MAX_MISSED_POLLS = 5;
const UPLOAD_FOLDER = "prompt-studio";

const EXTENSIONS: Record<ImageInput["mimeType"], string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export interface ComfyOptions {
  /** Address of the ComfyUI server, e.g. "http://127.0.0.1:8188". */
  url: string;
  pollMs?: number;
}

/** The address as typed, e.g. "127.0.0.1:8188", made complete; undefined when it cannot be one. */
export function comfyAddress(text: string): string | undefined {
  const typed = text.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return undefined;
    return (url.origin + url.pathname).replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

interface HistoryEntry {
  status?: { status_str?: string; messages?: [string, Record<string, unknown>][] };
  outputs?: Record<string, { images?: { filename: string; subfolder?: string; type?: string }[] }>;
}
/** Queue entries are lists whose second item is the prompt id. */
interface Queue { queue_running: unknown[][]; queue_pending: unknown[][] }
type NodeInfo = { input?: { required?: Record<string, [unknown, { options?: unknown }?]> } };

const failure = (kind: RunnerErrorKind, message: string, options?: { detail?: string; cause?: unknown }) => new RunnerError("comfyui", kind, message, options);

/** Calls to one ComfyUI server; every failure is a RunnerError. */
function connect(url: string) {
  const base = url.replace(/\/+$/, "");

  async function send(path: string, signal: AbortSignal | undefined, init: RequestInit = {}): Promise<Buffer> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let response: Response;
    let body: Buffer;
    try {
      // The user agreed to send photos to this address only, so a redirect is refused.
      response = await fetch(base + path, { ...init, redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      body = Buffer.from(await response.arrayBuffer());
    } catch (cause) {
      throw failure("unavailable", "Could not reach ComfyUI.", { cause });
    }
    if (response.ok) return body;
    const detail = body.toString("utf8").slice(0, 2_000);
    if (response.status === 401 || response.status === 403) throw failure("auth", "ComfyUI refused access.", { detail });
    throw failure("runner-failed", rejection(detail) ?? `ComfyUI: HTTP ${response.status}`, { detail });
  }

  async function json<T>(path: string, signal: AbortSignal | undefined, init?: RequestInit): Promise<T> {
    const body = await send(path, signal, init);
    try {
      return JSON.parse(body.toString("utf8")) as T;
    } catch (cause) {
      throw failure("unavailable", "The address did not answer like ComfyUI.", { cause });
    }
  }

  const post = (data: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

  return {
    version: async (signal?: AbortSignal) => (await json<{ system?: { comfyui_version?: string } }>("/system_stats", signal)).system?.comfyui_version,

    /** Undefined when this ComfyUI does not have the node. */
    node: async (type: string, signal?: AbortSignal) => (await json<Record<string, NodeInfo>>(`/object_info/${encodeURIComponent(type)}`, signal))[type],

    /** Returns the name LoadImage finds the photo under. */
    async upload(image: ImageInput, signal: AbortSignal): Promise<string> {
      const bytes = await readFile(image.path);
      const form = new FormData();
      const name = `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${EXTENSIONS[image.mimeType]}`;
      form.set("image", new Blob([new Uint8Array(bytes)], { type: image.mimeType }), name);
      form.set("subfolder", UPLOAD_FOLDER);
      form.set("overwrite", "true");
      const saved = await json<{ name: string; subfolder?: string }>("/upload/image", signal, { method: "POST", body: form });
      return saved.subfolder ? `${saved.subfolder}/${saved.name}` : saved.name;
    },

    async submit(graph: ComfyGraph, id: string): Promise<string> {
      // Not cancelled halfway: only a finished answer tells whether there is work to stop.
      return (await json<{ prompt_id?: string }>("/prompt", undefined, post({ prompt: graph, prompt_id: id }))).prompt_id ?? id;
    },

    history: async (id: string, signal: AbortSignal) => (await json<Record<string, HistoryEntry>>(`/history/${id}`, signal))[id],

    async isQueued(id: string, signal: AbortSignal): Promise<boolean> {
      const queue = await json<Queue>("/queue", signal);
      return [...queue.queue_running, ...queue.queue_pending].some((entry) => entry[1] === id);
    },

    /** Stops this request only; other work in ComfyUI goes on. */
    async stop(id: string): Promise<void> {
      const signal = AbortSignal.timeout(STOP_TIMEOUT_MS);
      await send("/queue", signal, post({ delete: [id] }));
      // An older ComfyUI ignores the id and interrupts whatever runs, so it is asked only while this request does.
      const { queue_running } = await json<Queue>("/queue", signal);
      if (queue_running.some((entry) => entry[1] === id)) await send("/interrupt", signal, post({ prompt_id: id }));
    },

    view: (image: { filename: string; subfolder?: string; type?: string }, signal: AbortSignal) =>
      send(`/view?${new URLSearchParams({ filename: image.filename, subfolder: image.subfolder ?? "", type: image.type ?? "output" })}`, signal),
  };
}
type Comfy = ReturnType<typeof connect>;

export function createComfyImageGenerator({ url, pollMs = POLL_MS }: ComfyOptions): ImageGenerator {
  return { generateImage };

  async function generateImage(req: GenerateImageRequest): Promise<GeneratedImage> {
    const locale = req.locale ?? "id";
    const started = Date.now();
    const timeout = AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const signal = AbortSignal.any([req.signal, timeout]);
    const comfy = connect(url);
    const sentPrompt = promptWithRatio(req.prompt, req.ratio);
    let submitted: string | undefined;
    try {
      signal.throwIfAborted();
      if (req.images.length > KLEIN_MAX_IMAGES) throw failure("runner-failed", tooManyImages(req.images.length, locale));
      const setup = await inspect(comfy, signal);
      if ("missing" in setup) throw failure("runner-failed", missingReason(setup, locale));
      const images: string[] = [];
      for (const image of req.images) images.push(await comfy.upload(image, signal));
      const graph = kleinGraph({ files: setup.files, prompt: sentPrompt, images, ...kleinSize(await aspect(sentPrompt, req.images)), seed: randomInt(2 ** 47) });

      signal.throwIfAborted();
      submitted = randomUUID();
      submitted = await comfy.submit(graph, submitted);
      const entry = await finished(comfy, submitted, signal, locale);
      submitted = undefined;

      const path = join(req.workDir, "generated.png");
      await writeFile(path, await comfy.view(resultImage(entry, locale), signal));
      return { path, sentPrompt, durationMs: Date.now() - started };
    } catch (err) {
      if (submitted) await comfy.stop(submitted).catch(() => {});
      if (req.signal.aborted) throw failure("aborted", "Job was cancelled.", { cause: err });
      if (timeout.aborted) throw failure("timeout", translate(locale, "Waktu generate gambar habis.", "Image generation timed out."), { cause: err });
      throw err instanceof RunnerError ? err : failure("runner-failed", translate(locale, "Generate lewat ComfyUI gagal.", "Generating with ComfyUI failed."), { cause: err });
    }
  }

  /** Waits until ComfyUI records the request as done. */
  async function finished(comfy: Comfy, id: string, signal: AbortSignal, locale: Locale): Promise<HistoryEntry> {
    let missed = 0;
    for (;;) {
      await sleep(pollMs, undefined, { signal });
      try {
        const entry = await comfy.history(id, signal);
        if (entry) return entry;
        if (!(await comfy.isQueued(id, signal))) {
          // It may have finished between the two answers.
          const late = await comfy.history(id, signal);
          if (late) return late;
          throw failure("runner-failed", translate(locale, "Permintaan ini sudah tidak ada di ComfyUI. Mungkin ComfyUI dimulai ulang atau antreannya dikosongkan.", "ComfyUI no longer has this request. It may have restarted, or its queue was cleared."));
        }
        missed = 0;
      } catch (err) {
        const unreachable = err instanceof RunnerError && err.kind === "unavailable";
        if (signal.aborted || !unreachable || ++missed >= MAX_MISSED_POLLS) throw err;
      }
    }
  }
}

/** The shape the prompt states; without one, the first photo's shape, so an edit keeps its frame. */
async function aspect(prompt: string, images: ImageInput[]): Promise<number> {
  const stated = statedAspect(prompt);
  if (stated) return stated;
  if (!images[0]) return 1;
  const { width, height } = await sharp(images[0].path).metadata();
  return width / height;
}

function resultImage(entry: HistoryEntry, locale: Locale) {
  const messages = new Map(entry.status?.messages ?? []);
  if (messages.has("execution_interrupted")) throw failure("runner-failed", translate(locale, "Generate dihentikan dari ComfyUI.", "Image generation was stopped in ComfyUI."));
  if (entry.status?.status_str === "error") {
    const error = messages.get("execution_error");
    const reason = String(error?.exception_message ?? "").trim();
    if (/OutOfMemory/i.test(String(error?.exception_type)) || /out of memory|allocation on device/i.test(reason)) {
      throw failure("runner-failed", translate(locale, "Memori GPU tidak cukup untuk ComfyUI. Tutup aplikasi lain yang memakai GPU, lalu coba lagi.", "ComfyUI ran out of GPU memory. Close other apps that use the GPU, then try again."), { detail: reason });
    }
    throw failure("runner-failed", reason ? translate(locale, `ComfyUI gagal: ${reason}`, `ComfyUI failed: ${reason}`) : translate(locale, "ComfyUI gagal tanpa menyebut alasan.", "ComfyUI failed without saying why."));
  }
  const image = entry.outputs?.[KLEIN_OUTPUT_NODE]?.images?.[0];
  if (!image) throw failure("runner-failed", translate(locale, "ComfyUI tidak menghasilkan gambar.", "ComfyUI did not produce an image."));
  return image;
}

/** Why ComfyUI turned a workflow down, from its error answer. */
function rejection(body: string): string | undefined {
  try {
    const { error, node_errors } = JSON.parse(body) as { error?: { message?: string }; node_errors?: Record<string, { errors?: { message?: string; details?: string }[] }> };
    const node = Object.values(node_errors ?? {})[0]?.errors?.[0];
    const reason = [node?.message, node?.details].filter(Boolean).join(": ") || error?.message;
    return reason ? `ComfyUI: ${reason}` : undefined;
  } catch {
    return undefined;
  }
}

function tooManyImages(count: number, locale: Locale): string {
  return translate(locale,
    `Prompt ini memakai ${count} foto, sedangkan workflow ComfyUI bawaan menerima paling banyak ${KLEIN_MAX_IMAGES}.`,
    `This prompt uses ${count} photos, but the built-in ComfyUI workflow accepts at most ${KLEIN_MAX_IMAGES}.`);
}

// ---------- Availability ----------

interface Missing { missing: { files: string[]; nodes: string[] } }

const NODE_TYPES = [...new Set(
  Object.values(kleinGraph({ files: { diffusion: "", textEncoder: "", vae: "" }, prompt: "", images: [""], width: 16, height: 16, seed: 0 })).map((node) => node.class_type),
)];

/** The model files to load, or what this ComfyUI lacks for the built-in workflow. */
async function inspect(comfy: Comfy, signal: AbortSignal): Promise<{ files: KleinFiles } | Missing> {
  const nodes = new Map(await Promise.all(NODE_TYPES.map(async (type) => [type, await comfy.node(type, signal)] as const)));
  const files: Partial<KleinFiles> = {};
  const missing = { files: [] as string[], nodes: NODE_TYPES.filter((type) => !nodes.get(type)) };
  for (const key of Object.keys(KLEIN_FILES) as KleinFile[]) {
    const { node, input, folder, published } = KLEIN_FILES[key];
    if (!nodes.get(node)) continue;
    const found = pickKleinFile(key, choices(nodes.get(node), input));
    if (found) files[key] = found;
    else missing.files.push(`${folder}/${published[0]}`);
  }
  return missing.files.length || missing.nodes.length ? { missing } : { files: files as KleinFiles };
}

/** A node lists its choices as `[names]`, or as `["COMBO", { options: names }]` in newer definitions. */
function choices(node: NodeInfo | undefined, input: string): string[] {
  const [first, extra] = node?.input?.required?.[input] ?? [];
  const names = Array.isArray(first) ? first : extra?.options;
  return Array.isArray(names) ? names.map(String) : [];
}

function missingReason({ missing: { files, nodes } }: Missing, locale: Locale): string {
  return [
    ...(files.length ? [translate(locale, `File model belum ada di ComfyUI: ${files.join(", ")}.`, `ComfyUI is missing model files: ${files.join(", ")}.`)] : []),
    ...(nodes.length ? [translate(locale, `ComfyUI perlu diperbarui; node ini belum ada: ${nodes.join(", ")}.`, `ComfyUI needs an update; it lacks these nodes: ${nodes.join(", ")}.`)] : []),
  ].join(" ");
}

/** Running, and able to run the built-in workflow. */
export async function comfyAvailability({ url, locale = "id", timeoutMs = 10_000 }: { url: string; locale?: Locale; timeoutMs?: number }): Promise<ImagegenAvailability> {
  const signal = AbortSignal.timeout(timeoutMs);
  const comfy = connect(url);
  try {
    const version = await comfy.version(signal);
    const setup = await inspect(comfy, signal);
    const known = version ? { version } : {};
    return "missing" in setup ? { state: "incomplete", ...known, reason: missingReason(setup, locale) } : { state: "ready", ...known };
  } catch {
    return { state: "unreachable", reason: availabilityReason("unreachable", locale) };
  }
}
