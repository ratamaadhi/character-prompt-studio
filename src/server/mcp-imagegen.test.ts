import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import sharp from "sharp";
import type { GenerateImageRequest } from "../core/runner/imagegen.ts";
import { RunnerError } from "../core/runner/types.ts";
import type { Job } from "./contract.ts";
import type { ImagegenBackend } from "./image-engine.server.ts";
import { confirmationBusyMessage } from "./mcp-services.ts";
import {
  handleImagegenMcp,
  IMAGEGEN_MCP_PATHS,
  registerImagegenTools,
  type ImagegenConfirmOptions,
  type ImagegenMcpServices,
} from "./mcp-imagegen.ts";
import { Service } from "./service.server.ts";
import { Store } from "./store.server.ts";

let dir: string;
let db: Store;
let calls: { req: GenerateImageRequest; release: (fail?: Error) => void }[];
let availability: Awaited<ReturnType<ImagegenBackend["availability"]>>;
let shade = 0;

const fakeBackend: ImagegenBackend = {
  availability: async () => availability,
  generate: (req) =>
    new Promise((resolve, reject) => {
      let settled = false;
      req.signal.addEventListener("abort", () => {
        if (!settled) {
          settled = true;
          reject(new RunnerError("codex", "aborted", "cancelled"));
        }
      });
      calls.push({
        req,
        release: async (fail) => {
          if (settled) return;
          settled = true;
          if (fail) return reject(fail);
          const path = join(req.workDir, "generated.png");
          shade += 15;
          await sharp({
            create: { width: 64, height: 96, channels: 3, background: { r: shade % 255, g: 50, b: 110 } },
          })
            .png()
            .toFile(path);
          resolve({
            path,
            sentPrompt: req.ratio === "auto" ? req.prompt : `Vertical ${req.ratio} frame.\n${req.prompt}`,
            durationMs: 420,
          });
        },
      });
    }),
};

function createService(storeInstance = db): Service {
  return new Service(storeInstance, undefined, undefined, async () => fakeBackend);
}

const preparedPath = (id: string) => join(dir, `${id}-prepared.jpg`);

function seedUpload(id: string, bytes = `jpg-${id}`) {
  if (db.uploads().some((u) => u.view.id === id)) return;
  writeFileSync(preparedPath(id), bytes);
  db.putUpload({
    view: { id, kind: "image", name: `${id}.jpg`, url: `/api/media/${id}` },
    original: join(dir, `${id}.jpg`),
    mime: "image/jpeg",
    prepared: { path: preparedPath(id), mimeType: "image/jpeg" },
  });
}

function seedJob(over: Partial<Job> = {}): Job {
  seedUpload("photo");
  return db.createJob({
    id: over.id ?? "job-1",
    menu: "character",
    status: "done",
    createdAt: new Date().toISOString(),
    runner: { runnerId: "claude-code", label: "Claude Code" },
    input: { menu: "character", uploadId: "photo", options: {} } as Job["input"],
    uploads: [db.upload("photo").view],
    rawEdited: false,
    panels: [
      { index: 0, text: "base prompt text", edited: false },
      { index: 1, text: "sheet prompt text", edited: false },
    ],
    result: {
      prompts: ["base prompt text", "sheet prompt text"],
      attachments: [
        {
          order: 1,
          label: "@image_1",
          image: { path: preparedPath("photo"), mimeType: "image/jpeg" },
          name: "photo.jpg",
        },
      ],
      refusal: null,
    },
    ...over,
  });
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 500 && !predicate(); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(predicate()).toBe(true);
}

async function createMcpHarness(
  studio: Service,
  services: ImagegenMcpServices = {},
  toolOptions?: { callTimeoutMs?: number },
) {
  const seenPaths: string[] = [];
  const server = new McpServer({ name: "prompt-studio-imagegen-test", version: "0.1.0" });
  registerImagegenTools(
    server,
    async (path, data) => {
      seenPaths.push(path);
      return handleImagegenMcp(studio, path, data, services);
    },
    toolOptions,
  );

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    seenPaths,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mcp-imagegen-test-"));
  db = new Store(dir);
  calls = [];
  availability = { state: "ready", version: "0.175.0" };
});

afterEach(async () => {
  for (const call of calls) {
    call.release(new RunnerError("codex", "aborted", "test cleanup"));
  }
  await until(() => db.generations().every((g) => g.status !== "queued" && g.status !== "running"));
  db.db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("mcp-imagegen", () => {
  it("menolak lampiran yang berubah setelah persetujuan ketika generate masih antre", async () => {
    const job = seedJob();
    const studio = createService();
    await studio.imagegen.generate(job.id, 0, "auto");
    await studio.imagegen.generate(job.id, 0, "auto");
    await until(() => calls.length === 2);
    const queued = await handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.generate, {
      jobId: job.id, panelIndex: 0, ratio: "auto",
    }, { confirm: async () => true }) as { id: string; status: string };
    expect(queued.status).toBe("queued");
    writeFileSync(preparedPath("photo"), "changed after approval");

    calls[0]!.release();
    await until(() => db.generation(queued.id).status === "failed");
    expect(db.generation(queued.id).error).toMatch(/attachment changed after approval/);
    expect(calls).toHaveLength(2);
  });

  it("tidak memasukkan generate ke antrean setelah sesi pemohon dibatalkan", async () => {
    const job = seedJob();
    const studio = createService();
    const controller = new AbortController();
    const confirm = async () => {
      controller.abort(new Error("Permintaan dibatalkan."));
      return true;
    };
    await expect(handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.generate, {
      jobId: job.id, panelIndex: 0, ratio: "auto",
    }, { confirm, signal: controller.signal })).rejects.toThrow(/dibatalkan/);
    expect(db.generations()).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it("mendaftarkan 5 tool imagegen dengan anotasi tepat, skema output, dan path privat /imagegen/*", async () => {
    const studio = createService();
    const confirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => false);
    const { client, seenPaths, close } = await createMcpHarness(studio, { confirm });
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "get_imagegen_status",
        "get_generation",
        "cancel_generation",
        "generate_image",
        "test_imagegen",
      ]);
      for (const tool of tools) {
        expect(tool.description).toBeTruthy();
        expect(tool.outputSchema).toBeDefined();
      }
      expect(tools.find((t) => t.name === "get_imagegen_status")?.annotations?.readOnlyHint).toBe(true);
      expect(tools.find((t) => t.name === "get_generation")?.annotations?.readOnlyHint).toBe(true);
      expect(tools.find((t) => t.name === "generate_image")?.annotations?.readOnlyHint).toBe(false);
      expect(tools.find((t) => t.name === "test_imagegen")?.annotations?.readOnlyHint).toBe(false);

      const statusRes = await client.callTool({ name: "get_imagegen_status", arguments: { refresh: true } });
      expect(statusRes.isError).toBeFalsy();
      expect(statusRes.structuredContent).toMatchObject({
        enabled: true,
        state: "ready",
        ready: true,
        canTest: true,
        version: "0.175.0",
        supportedMenus: ["character", "composer", "reverse"],
      });
      expect(confirm).not.toHaveBeenCalled();
      expect(seenPaths).toEqual([IMAGEGEN_MCP_PATHS.status]);
    } finally {
      await close();
    }
  });

  it("readiness, get, dan cancel berjalan tanpa konfirmasi dan tidak membocorkan path internal/kredensial", async () => {
    seedJob();
    db.saveConnection({
      name: "Rahasia",
      baseUrl: "https://example.com/v1",
      defaultModel: "gpt-4o",
      apiKey: "sk-secret-connection-key-123456",
    });
    const studio = createService();
    const { client, close } = await createMcpHarness(studio, {}); // no confirm provided

    try {
      // Create 2 generations via desktop D22 path (still works unchanged without MCP confirm)
      const g1 = await studio.imagegen.generate("job-1", 0, "auto");
      const g2 = await studio.imagegen.generate("job-1", 1, "auto");
      const g3 = await studio.imagegen.generate("job-1", 0, "auto");
      await until(() => calls.length === 2);

      // Cancel queued generation via MCP without confirm
      const cancelQueued = await client.callTool({
        name: "cancel_generation",
        arguments: { generationId: g3.id },
      });
      expect(cancelQueued.isError).toBeFalsy();
      expect(cancelQueued.structuredContent).toMatchObject({
        id: g3.id,
        status: "cancelled",
        error: "Image generation was cancelled.",
      });

      // Finish g1, check get_generation includes projected image without internal paths
      // Two run side by side, so either may reach Codex first.
      calls.find((call) => call.req.prompt === "base prompt text")!.release();
      await until(() => db.generation(g1.id).status === "done");

      const got = await client.callTool({
        name: "get_generation",
        arguments: { generationId: g1.id },
      });
      expect(got.isError).toBeFalsy();
      expect(got.structuredContent).toMatchObject({
        id: g1.id,
        jobId: "job-1",
        panelIndex: 0,
        status: "done",
        ratio: "auto",
        sent: {
          prompt: "base prompt text",
          attachments: [{ order: 1, name: "photo.jpg" }],
        },
        image: {
          id: expect.any(String),
          kind: "image",
          name: "JOB 001 Base 01.png",
          origin: { kind: "generated", jobId: "job-1", panelIndex: 0 },
        },
      });

      const serialized = JSON.stringify(got);
      expect(serialized).not.toContain(dir);
      expect(serialized).not.toContain("/api/media/");
      expect(serialized).not.toContain("prepared.jpg");
      expect(serialized).not.toContain("sk-secret-connection");

      // Cancel running g2 cleanly
      const cancelRunning = await client.callTool({
        name: "cancel_generation",
        arguments: { generationId: g2.id },
      });
      expect(cancelRunning.isError).toBeFalsy();
      await until(() => db.generation(g2.id).status === "cancelled");
    } finally {
      await close();
    }
  });

  it("menyebut alamat ComfyUI di dialog saat ComfyUI yang dipilih", async () => {
    seedJob();
    const studio = createService();
    await studio.imagegen.setComfyUrl("127.0.0.1:8188");
    const status = await studio.imagegen.setEngine("comfyui");
    expect(status.engine).toBe("comfyui");
    const confirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => false);
    await expect(handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.generate, { jobId: "job-1", panelIndex: 0 }, { confirm })).rejects.toThrow(/tidak disetujui/);
    await expect(handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.test, {}, { confirm })).rejects.toThrow(/tidak disetujui/);
    for (const [options] of confirm.mock.calls) {
      expect(options.message).toContain("http://127.0.0.1:8188");
      expect(`${options.message}${options.detail}`).not.toContain("Codex");
    }
    expect(confirm.mock.calls[0]![0].message).toContain("The prompt and 1 attachment are sent to that address.");
    expect(calls).toEqual([]);
  });

  it("memakai mesin yang diminta tanpa mengubah mesin bawaan", async () => {
    seedJob();
    const studio = createService();
    await studio.imagegen.setComfyUrl("127.0.0.1:8188");
    const confirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => true);
    const request = { jobId: "job-1", panelIndex: 0, engine: "comfyui", requestId: "pilih-mesin" };
    const generation = await handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.generate, request, { confirm });
    expect(generation).toMatchObject({ engine: "comfyui" });
    expect(confirm.mock.calls[0]![0].message).toContain("http://127.0.0.1:8188");
    await expect(handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.generate, { ...request, engine: "codex" }, { confirm })).rejects.toThrow(/payload berbeda/);
    expect(await handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.status, {})).toMatchObject({ engine: "codex" });
    expect(await handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.status, { engine: "comfyui" })).toMatchObject({ engine: "comfyui" });
    await until(() => calls.length === 1);
  });

  it("menolak uji generate bila mesin diganti saat dialog terbuka", async () => {
    const studio = createService();
    await studio.imagegen.setComfyUrl("127.0.0.1:8188");
    await studio.imagegen.setEngine("comfyui");
    const confirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => {
      await studio.imagegen.setEngine("codex");
      return true;
    });
    await expect(handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.test, {}, { confirm })).rejects.toThrow(/berubah/);
    expect(calls).toEqual([]);
  });

  it("menolak permintaan saat confirm tidak ada, ditolak user, gagal/timeout, atau kondisi tidak tersedia tanpa menyentuh backend", async () => {
    seedJob();
    seedJob({ id: "job-motion", menu: "motion" });
    seedJob({ id: "job-running", status: "running" });
    const studio = createService();

    // 1. Missing services.confirm
    await expect(
      handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.generate, { jobId: "job-1", panelIndex: 0, ratio: "1:1" }, {}),
    ).rejects.toThrow(/Konfirmasi pengguna tidak tersedia/);
    await expect(handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.test, {}, {})).rejects.toThrow(
      /Konfirmasi pengguna tidak tersedia/,
    );
    expect(calls).toHaveLength(0);

    // 2. User rejects confirmation (returns false)
    const denyConfirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => false);
    const denied = await createMcpHarness(studio, { confirm: denyConfirm });
    try {
      const genDenied = await denied.client.callTool({
        name: "generate_image",
        arguments: { jobId: "job-1", panelIndex: 0, ratio: "auto" },
      });
      expect(genDenied.isError).toBe(true);
      expect(JSON.stringify(genDenied.content)).toContain("tidak disetujui");

      const testDenied = await denied.client.callTool({
        name: "test_imagegen",
        arguments: {},
      });
      expect(testDenied.isError).toBe(true);
      expect(JSON.stringify(testDenied.content)).toContain("tidak disetujui");
      expect(denyConfirm).toHaveBeenCalledTimes(2);
      expect(calls).toHaveLength(0);
      expect(db.generations()).toHaveLength(0);
    } finally {
      await denied.close();
    }

    // 3. Confirm throws or times out
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        { confirm: async () => { throw new Error("Dialog crash"); } },
      ),
    ).rejects.toThrow(/Konfirmasi pengguna gagal/);

    let abortedByTimeout = false;
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        {
          confirmTimeoutMs: 25,
          confirm: (_opts, signal) =>
            new Promise<boolean>(() => {
              signal?.addEventListener("abort", () => {
                abortedByTimeout = true;
              });
            }),
        },
      ),
    ).rejects.toThrow(/melewati batas waktu/);
    expect(abortedByTimeout).toBe(true);
    expect(calls).toHaveLength(0);

    // 4. Unavailable states & invalid jobs deny BEFORE asking confirm
    const neverAskedConfirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => true);

    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-motion", panelIndex: 0, ratio: "auto" },
        { confirm: neverAskedConfirm },
      ),
    ).rejects.toThrow(/Motion/);

    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-running", panelIndex: 0, ratio: "auto" },
        { confirm: neverAskedConfirm },
      ),
    ).rejects.toThrow(/has not finished/);

    await studio.imagegen.setEnabled(false);
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        { confirm: neverAskedConfirm },
      ),
    ).rejects.toThrow(/disabled/);
    await studio.imagegen.setEnabled(true);

    availability = { state: "api-key", reason: "Perlu login ChatGPT berbayar." };
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        { confirm: neverAskedConfirm },
      ),
    ).rejects.toThrow(/Perlu login ChatGPT/);
    await expect(
      handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.test, {}, { confirm: neverAskedConfirm }),
    ).rejects.toThrow(/Perlu login ChatGPT/);

    expect(neverAskedConfirm).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("memvalidasi ulang snapshot saat confirm dan menolak jika prompt, lampiran, atau kesiapan berubah sebelum submit", async () => {
    seedJob();
    db.setJobName("job-1", "Nama\nLampiran: Tidak ada\u202e");
    const studio = createService();

    // Case A: Prompt edited while confirm dialog is open
    let capturedOptions: ImagegenConfirmOptions | undefined;
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        {
          confirm: async (opts) => {
            capturedOptions = opts;
            studio.panel("job-1", 0, "edited prompt during confirm");
            return true;
          },
        },
      ),
    ).rejects.toThrow(/changed while waiting for approval/);
    expect(capturedOptions?.title).toBe("Confirm image generation");
    expect(capturedOptions?.prompt).toContain("base prompt text");
    expect(capturedOptions?.detail).toContain("photo.jpg");
    expect(capturedOptions?.detail).toContain("Nama Lampiran: Tidak ada");
    expect(capturedOptions?.detail).not.toMatch(/\nLampiran: Tidak ada|\u202e/u);
    expect(capturedOptions?.message).toContain("Aspect ratio follows the prompt");
    expect(capturedOptions?.message).toContain("1 attachment");
    expect(capturedOptions?.detail).not.toContain(dir);
    expect(calls).toHaveLength(0);
    expect(db.generations()).toHaveLength(0);

    // Restore prompt for next mismatch checks
    studio.panel("job-1", 0, "base prompt text");

    // Case B: Attachment bytes changed on disk while confirm dialog is open
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        {
          confirm: async () => {
            writeFileSync(preparedPath("photo"), "tampered-image-bytes");
            return true;
          },
        },
      ),
    ).rejects.toThrow(/changed while waiting for approval/);
    expect(calls).toHaveLength(0);

    // Case C: Attachment deleted while confirm dialog is open
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        {
          confirm: async () => {
            rmSync(preparedPath("photo"));
            return true;
          },
        },
      ),
    ).rejects.toThrow(/reference image.*missing/i);
    expect(calls).toHaveLength(0);

    // Restore attachment and test Case D: Attachment moved to Sampah during confirm
    writeFileSync(preparedPath("photo"), "restored-bytes");
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        {
          confirm: async () => {
            studio.setUploadsTrashed(["photo"], true);
            return true;
          },
        },
      ),
    ).rejects.toThrow(/changed while waiting for approval/);
    studio.setUploadsTrashed(["photo"], false);
    expect(calls).toHaveLength(0);

    // Case E: Codex becomes unavailable while confirm dialog is open (generate & test)
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto" },
        {
          confirm: async () => {
            availability = { state: "not-logged-in", reason: "Codex belum login." };
            return true;
          },
        },
      ),
    ).rejects.toThrow(/Codex belum login/);

    availability = { state: "ready", version: "0.175.0" };
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.test,
        {},
        {
          confirm: async () => {
            availability = { state: "not-logged-in", reason: "Codex logout saat konfirmasi." };
            return true;
          },
        },
      ),
    ).rejects.toThrow(/Codex logout saat konfirmasi/);
    expect(calls).toHaveLength(0);
  });

  it("memberi tahu jika dialog lain sedang terbuka dan tidak mengantre Generate", async () => {
    seedJob();
    await expect(handleImagegenMcp(createService(), IMAGEGEN_MCP_PATHS.generate, {
      jobId: "job-1", panelIndex: 0, ratio: "auto",
    }, { confirm: async () => { throw new Error(confirmationBusyMessage); } })).rejects.toThrow(confirmationBusyMessage);
    expect(db.generations()).toHaveLength(0);
  });

  it("menjalankan generate dan paid test tepat sekali setelah disetujui, dengan urutan lampiran dan batas durasi", async () => {
    seedUpload("face");
    seedUpload("outfit");
    seedJob({
      id: "job-comp",
      menu: "composer",
      input: {
        menu: "composer",
        images: [
          { label: "@image_1", uploadId: "face" },
          { label: "@image_2", uploadId: "outfit" },
        ],
        preset: "outfit",
        mapping: {
          identity: "@image_1",
          outfit: "@image_2",
          pose: "@image_1",
          background: "@image_1",
          light: "@image_1",
        },
      },
      uploads: [db.upload("face").view, db.upload("outfit").view],
      panels: [{ index: 0, text: "composer prompt @image_1 @image_2", edited: false }],
      result: {
        prompts: ["composer prompt @image_1 @image_2"],
        attachments: [
          { order: 2, label: "@image_2", image: { path: preparedPath("outfit"), mimeType: "image/jpeg" }, name: "outfit.jpg" },
          { order: 1, label: "@image_1", image: { path: preparedPath("face"), mimeType: "image/jpeg" }, name: "face.jpg" },
        ],
        refusal: null,
      },
    });

    const studio = createService();
    const confirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(async () => true);
    const { client, close } = await createMcpHarness(studio, { confirm, testTimeoutMs: 5_000 });

    try {
      // Authorized generate submits once
      const genRes = await client.callTool({
        name: "generate_image",
        arguments: { jobId: "job-comp", panelIndex: 0, ratio: "auto", requestId: "req-comp-1" },
      });
      expect(genRes.isError).toBeFalsy();
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(confirm.mock.calls[0]![0].detail).toContain("1. @image_1 — face.jpg");
      expect(confirm.mock.calls[0]![0].detail).toContain("2. @image_2 — outfit.jpg");

      await until(() => calls.length === 1);
      expect(calls[0]!.req.ratio).toBe("auto");
      expect(calls[0]!.req.prompt).toBe("composer prompt @image_1 @image_2");
      expect(calls[0]!.req.images.map((i) => i.path)).toEqual([
        join(calls[0]!.req.workDir, "approved-1.jpg"),
        join(calls[0]!.req.workDir, "approved-2.jpg"),
      ]);
      expect(calls[0]!.req.images.map((i) => (i as { name?: string }).name)).toEqual(["face.jpg", "outfit.jpg"]);
      calls[0]!.release();
      await until(() => db.generations("job-comp")[0]?.status === "done");

      // Authorized paid test submits once and does not add to gallery
      const galleryBefore = studio.listGallery(false).length;
      const testPromise = client.callTool({ name: "test_imagegen", arguments: {} });
      await until(() => calls.length === 2);
      expect(calls[1]!.req.ratio).toBe("1:1");
      expect(calls[1]!.req.images).toEqual([]);
      calls[1]!.release();
      const testRes = await testPromise;
      expect(testRes.isError).toBeFalsy();
      expect(testRes.structuredContent).toMatchObject({
        enabled: true,
        state: "ready",
        ready: true,
        test: { passed: true },
      });
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(studio.listGallery(false)).toHaveLength(galleryBefore);
    } finally {
      await close();
    }
  });

  it("menangani race requestId, retry tahan restart tanpa retry kuota otomatis, dan penolakan payload berbeda", async () => {
    seedJob();
    const studio = createService();
    let releaseConfirm!: (approved: boolean) => void;
    const confirm = vi.fn<NonNullable<ImagegenMcpServices["confirm"]>>(
      () => new Promise<boolean>((resolve) => {
        releaseConfirm = resolve;
      }),
    );

    // 1. Concurrent race on same requestId during pending confirmation
    const callA = handleImagegenMcp(
      studio,
      IMAGEGEN_MCP_PATHS.generate,
      { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-race" },
      { confirm },
    );
    const callB = handleImagegenMcp(
      studio,
      IMAGEGEN_MCP_PATHS.generate,
      { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-race" },
      { confirm },
    );

    // Different payload with same in-flight requestId must be rejected immediately
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 1, ratio: "auto", requestId: "req-race" },
        { confirm },
      ),
    ).rejects.toThrow(/payload berbeda/);

    await until(() => confirm.mock.calls.length === 1);
    releaseConfirm(true);
    const [resA, resB] = await Promise.all([callA, callB]);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect((resA as { id: string }).id).toBe((resB as { id: string }).id);

    await until(() => calls.length === 1);
    // Simulate Codex quota/runner failure: must NOT automatically retry!
    calls[0]!.release(new RunnerError("codex", "runner-failed", "Kuota habis."));
    const genId = (resA as { id: string }).id;
    await until(() => db.generation(genId).status === "failed");
    expect(calls).toHaveLength(1);

    // Edit panel and retry with same requestId -> still returns original failed generation without re-confirming or retrying quota
    studio.panel("job-1", 0, "changed later");
    const retryFailed = await handleImagegenMcp(
      studio,
      IMAGEGEN_MCP_PATHS.generate,
      { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-race" },
      { confirm },
    );
    expect(retryFailed).toMatchObject({ id: genId, status: "failed", error: "Kuota habis." });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);

    // Changed payload on committed requestId is rejected
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "1:1", requestId: "req-race" },
        { confirm },
      ),
    ).rejects.toThrow(/payload berbeda/);

    // 2. Denied request does NOT consume requestId
    const denyOnce = vi
      .fn<NonNullable<ImagegenMcpServices["confirm"]>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.generate,
        { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-deny-then-ok" },
        { confirm: denyOnce },
      ),
    ).rejects.toThrow(/tidak disetujui/);
    const recovered = await handleImagegenMcp(
      studio,
      IMAGEGEN_MCP_PATHS.generate,
      { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-deny-then-ok" },
      { confirm: denyOnce },
    );
    const recoveredId = (recovered as { id: string }).id;
    expect(denyOnce).toHaveBeenCalledTimes(2);
    await until(() => calls.length === 2);
    calls[1]!.release();
    await until(() => db.generation(recoveredId).status === "done");

    // 3. Durable across Store restart (interrupted generation stays cancelled, retry returns it without re-running)
    const { payloadHash } = db.generationRequest("req-deny-then-ok")!;
    db.createGenerationWithRequest(
      {
        id: "gen-interrupted",
        jobId: "job-1",
        panelIndex: 0,
        status: "running",
        ratio: "auto",
        createdAt: new Date().toISOString(),
        sent: { prompt: "p", attachments: [] },
      },
      { requestId: "req-interrupted", payloadHash },
    );
    db.db.close();
    db = new Store(dir);
    const studioRestarted = createService(db);
    expect(db.generation("gen-interrupted").status).toBe("cancelled");

    const retryDoneAfterRestart = await handleImagegenMcp(
      studioRestarted,
      IMAGEGEN_MCP_PATHS.generate,
      { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-deny-then-ok" },
      { confirm: vi.fn(async () => false) },
    );
    expect(retryDoneAfterRestart).toMatchObject({ id: recoveredId, status: "done" });

    const retryInterruptedAfterRestart = await handleImagegenMcp(
      studioRestarted,
      IMAGEGEN_MCP_PATHS.generate,
      { jobId: "job-1", panelIndex: 0, ratio: "auto", requestId: "req-interrupted" },
      { confirm: vi.fn(async () => false) },
    );
    expect(retryInterruptedAfterRestart).toMatchObject({
      id: "gen-interrupted",
      status: "cancelled",
      error: "Dihentikan karena app ditutup.",
    });
    expect(calls).toHaveLength(2);
  });

  it("membatasi durasi panggilan MCP dan menyamarkan kredensial maupun path internal di error", async () => {
    seedJob();
    const studio = createService();

    // 1. Bounded MCP wrapper call timeout
    const server = new McpServer({ name: "timeout-test", version: "0.1.0" });
    registerImagegenTools(
      server,
      () => new Promise(() => {}), // hangs forever
      { callTimeoutMs: 30 },
    );
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "timeout-client", version: "1.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const timedOut = await client.callTool({ name: "get_imagegen_status", arguments: {} });
      expect(timedOut.isError).toBe(true);
      expect(JSON.stringify(timedOut.content)).toContain("melewati batas waktu");
    } finally {
      await Promise.all([client.close(), server.close()]);
    }

    // 2. Bounded test_imagegen timeout aborts underlying Codex backend call
    await expect(
      handleImagegenMcp(
        studio,
        IMAGEGEN_MCP_PATHS.test,
        {},
        {
          confirm: async () => true,
          // Long enough for a busy machine to reach the backend, which then never answers.
          testTimeoutMs: 1_000,
        },
      ),
    ).rejects.toThrow(/Waktu uji generate gambar habis/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req.signal.aborted).toBe(true);

    // 3. Redacts secrets and internal paths in availability reasons & errors
    availability = {
      state: "unknown",
      reason: `Gagal membaca /Users/tama/.codex/auth.json dengan Bearer tok-secret-123 dan sk-abcdef123456 di ${dir}`,
    };
    const status = (await handleImagegenMcp(studio, IMAGEGEN_MCP_PATHS.status, { refresh: true }, {})) as {
      reason?: string;
    };
    expect(status.reason).toBeDefined();
    expect(status.reason).not.toContain("/Users/tama");
    expect(status.reason).not.toContain("sk-abcdef");
    expect(status.reason).not.toContain("tok-secret-123");
    expect(status.reason).not.toContain(dir);
  });
});
