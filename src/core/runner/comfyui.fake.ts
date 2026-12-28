// A stand-in ComfyUI server for tests: queue, history, uploads and cancelling, without generating.
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { ComfyGraph } from "./comfyui-klein.ts";

const FILES = {
  UNETLoader: { unet_name: ["z_image_turbo.safetensors", "flux-2-klein-4b.safetensors"] },
  CLIPLoader: { clip_name: ["qwen3.5_9b.safetensors", "qwen_3_4b_fp4_flux2.safetensors"] },
  VAELoader: { vae_name: ["ae.safetensors", "flux2-vae.safetensors"] },
};

export async function fakeComfy() {
  const state = {
    files: structuredClone(FILES) as Record<string, Record<string, string[]>>,
    missingNodes: [] as string[],
    /** `run`: finish at once; `hold`: stay running; `wait`: stay queued behind other work. */
    mode: "run" as "run" | "hold" | "wait",
    /** Overrides how a finished request is recorded. */
    history: undefined as unknown,
    rejectPrompt: undefined as unknown,
    image: Buffer.from("image bytes") as Buffer,
    uploads: [] as { name: string; type: string; subfolder: string }[],
    prompts: [] as { id: string; graph: ComfyGraph }[],
    running: ["someone-else"] as string[],
    pending: [] as string[],
    interrupted: [] as string[],
    viewed: [] as string[],
  };
  const done = new Map<string, unknown>();

  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, "http://fake");
    const answer = (data: unknown, status = 200) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
    const [, route, name] = url.pathname.split("/");
    if (route === "system_stats") return answer({ system: { comfyui_version: "0.3.60" } });
    if (route === "object_info") {
      if (state.missingNodes.includes(name!)) return answer({});
      const required = Object.fromEntries(Object.entries(state.files[name!] ?? {}).map(([input, names]) => [input, [names]]));
      return answer({ [name!]: { input: { required } } });
    }
    if (route === "upload") {
      const form = await new Response(new Uint8Array(await read(request)), { headers: { "content-type": request.headers["content-type"]! } }).formData();
      const file = form.get("image") as File;
      const subfolder = String(form.get("subfolder"));
      state.uploads.push({ name: file.name, type: file.type, subfolder });
      return answer({ name: file.name, subfolder, type: "input" });
    }
    if (route === "prompt") {
      const body = JSON.parse((await read(request)).toString()) as { prompt: ComfyGraph; prompt_id: string };
      if (state.rejectPrompt) return answer(state.rejectPrompt, 400);
      state.prompts.push({ id: body.prompt_id, graph: body.prompt });
      if (state.mode === "hold") state.running = [body.prompt_id];
      else if (state.mode === "wait") state.pending.push(body.prompt_id);
      else done.set(body.prompt_id, state.history ?? { status: { status_str: "success", messages: [] }, outputs: { output: { images: [{ filename: "result.png", subfolder: "", type: "temp" }] } } });
      return answer({ prompt_id: body.prompt_id });
    }
    if (route === "history") return answer(done.has(name!) ? { [name!]: done.get(name!) } : {});
    if (route === "queue") {
      if (request.method === "GET") return answer({ queue_running: state.running.map((id) => [0, id]), queue_pending: state.pending.map((id) => [1, id]) });
      const { delete: ids } = JSON.parse((await read(request)).toString()) as { delete: string[] };
      state.pending = state.pending.filter((id) => !ids.includes(id));
      return response.end();
    }
    if (route === "interrupt") {
      state.interrupted.push((JSON.parse((await read(request)).toString()) as { prompt_id: string }).prompt_id);
      state.running = [];
      return response.end();
    }
    if (route === "view") { state.viewed.push(url.search); return response.end(state.image); }
    return answer({}, 404);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    state,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}

async function read(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}
