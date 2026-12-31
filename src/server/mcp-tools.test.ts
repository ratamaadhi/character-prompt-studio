import { describe, it, expect, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { McpServer } from "@modelcontextprotocol/server";
import type { Job, StartJobRequest, Upload } from "./contract.ts";
import { projectJob } from "./mcp-operations.ts";
import { registerJobTools, type McpJobBackend } from "./mcp-tools.ts";

async function createTestHarness(overrides: Partial<McpJobBackend> = {}) {
  const backend: McpJobBackend = {
    upload: vi.fn(async (filePath: string): Promise<Upload> => ({
      id: "up-1",
      kind: "image",
      name: filePath.split("/").pop() ?? "image.png",
      url: "/api/media/up-1",
      sha256: "abc123",
      width: 1024,
      height: 1536,
    })),
    start: vi.fn(async (_req: StartJobRequest, _requestId?: string) => ({ jobId: "job-1" })),
    get: vi.fn(async (jobId: string): Promise<Job> => ({
      id: jobId,
      number: 1,
      menu: "character",
      status: "running",
      createdAt: "2026-12-14T00:00:00.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: { menu: "character", uploadId: "up-1", options: {} },
      uploads: [{ id: "up-1", kind: "image", name: "hero.png", url: "/api/media/up-1" }],
      panels: [],
      rawEdited: false,
    })),
    cancel: vi.fn(async (jobId: string): Promise<Job> => ({
      id: jobId,
      number: 1,
      menu: "character",
      status: "cancelled",
      createdAt: "2026-12-14T00:00:00.000Z",
      finishedAt: "2026-12-14T00:01:00.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: { menu: "character", uploadId: "up-1", options: {} },
      uploads: [{ id: "up-1", kind: "image", name: "hero.png", url: "/api/media/up-1" }],
      panels: [],
      rawEdited: false,
      error: { kind: "aborted", message: "Job dibatalkan." },
    })),
    ...overrides,
  };

  const server = new McpServer({ name: "prompt-studio-test", version: "0.1.0" });
  registerJobTools(server, backend);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    backend,
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

describe("registerJobTools", () => {
  it("mendaftarkan keempat tool job publik dengan deskripsi bahasa Indonesia dan skema output", async () => {
    const { client, close } = await createTestHarness();
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual([
        "upload_media",
        "start_job",
        "get_job",
        "cancel_job",
      ]);
      for (const tool of tools) {
        expect(tool.description).toBeTruthy();
        expect(tool.outputSchema).toBeDefined();
      }
      expect(tools.find((t) => t.name === "get_job")?.annotations?.readOnlyHint).toBe(true);
    } finally {
      await close();
    }
  });

  it("upload_media mewajibkan path absolut, memproyeksi hasil aman, dan menerjemahkan error OS", async () => {
    const secretUpload = {
      id: "up-secret",
      kind: "image" as const,
      name: "photo.jpg",
      url: "/api/media/up-secret",
      sha256: "deadbeef",
      width: 800,
      height: 1200,
      original: "/Users/tama/.prompt-studio/media/up-secret/original.jpg",
      prepared: { path: "/Users/tama/.prompt-studio/media/up-secret/prepared.jpg", mimeType: "image/jpeg" },
    } as Upload;

    const enoent = Object.assign(
      new Error("ENOENT: no such file or directory, open '/Users/tama/private/missing.png'"),
      { code: "ENOENT" },
    );
    const uploadMock = vi
      .fn<McpJobBackend["upload"]>()
      .mockResolvedValueOnce(secretUpload)
      .mockRejectedValueOnce(enoent);

    const { client, close } = await createTestHarness({ upload: uploadMock });
    try {
      const relative = await client.callTool({
        name: "upload_media",
        arguments: { filePath: "relative/photo.jpg" },
      });
      expect(relative.isError).toBe(true);
      expect(JSON.stringify(relative.content)).toContain("absolut");
      expect(uploadMock).not.toHaveBeenCalled();

      const ok = await client.callTool({
        name: "upload_media",
        arguments: { filePath: "  /tmp/photo.jpg  " },
      });
      expect(ok.isError).toBeFalsy();
      expect(uploadMock).toHaveBeenCalledWith("/tmp/photo.jpg");
      expect(ok.structuredContent).toEqual({
        id: "up-secret",
        kind: "image",
        name: "photo.jpg",
        sha256: "deadbeef",
        width: 800,
        height: 1200,
      });
      const text = JSON.stringify(ok);
      expect(text).not.toContain("/Users/tama");
      expect(text).not.toContain("prepared.jpg");
      expect(text).not.toContain("/api/media/");

      const missing = await client.callTool({
        name: "upload_media",
        arguments: { filePath: "/Users/tama/private/missing.png" },
      });
      expect(missing.isError).toBe(true);
      expect(missing.content).toEqual([{ type: "text", text: "File not found." }]);
    } finally {
      await close();
    }
  });

  it("start_job memvalidasi union tiap menu, pemetaan Composer, runner selection, dan requestId", async () => {
    const startMock = vi.fn<McpJobBackend["start"]>(async () => ({ jobId: "job-99" }));
    const { client, close } = await createTestHarness({ start: startMock });
    try {
      // Character menu
      const charRes = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "codex", model: "gpt-5" },
          input: {
            menu: "character",
            uploadId: "up-1",
            options: { style: "cinematic", sheetVariant: "3-panel", intensity: 2 },
          },
          requestId: "req-char-1",
        },
      });
      expect(charRes.isError).toBeFalsy();
      expect(charRes.structuredContent).toEqual({ jobId: "job-99" });
      expect(startMock).toHaveBeenLastCalledWith(
        {
          runner: { runnerId: "codex", model: "gpt-5" },
          input: {
            menu: "character",
            uploadId: "up-1",
            options: { style: "cinematic", sheetVariant: "3-panel", intensity: 2 },
          },
        },
        "req-char-1",
      );

      // Composer menu with default mapping from preset
      const compRes = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "openai-compatible", connectionId: "conn-1" },
          input: {
            menu: "composer",
            images: [
              { label: "@image_1", uploadId: "up-1" },
              { label: "@image_2", uploadId: "up-2" },
            ],
            preset: "outfit",
            variants: 2,
          },
        },
      });
      expect(compRes.isError).toBeFalsy();
      expect(startMock).toHaveBeenLastCalledWith({
        runner: { runnerId: "openai-compatible", connectionId: "conn-1" },
        input: {
          menu: "composer",
          images: [
            { label: "@image_1", uploadId: "up-1" },
            { label: "@image_2", uploadId: "up-2" },
          ],
          preset: "outfit",
          mapping: {
            identity: "@image_1",
            outfit: "@image_2",
            pose: "@image_1",
            background: "@image_1",
            light: "@image_1",
          },
          variants: 2,
        },
      });

      // Motion menu
      const motionRes = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "claude-code" },
          input: {
            menu: "motion",
            photoUploadId: "up-photo",
            videoUploadId: "up-video",
            options: {
              style: "studio-clean",
              motionSpeed: "slow-motion",
              objects: "drop",
              scene: { mode: "new-scene", description: "Rainy neon alley at night" },
            },
          },
        },
      });
      expect(motionRes.isError).toBeFalsy();

      // Reverse menu
      const reverseRes = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "antigravity" },
          input: {
            menu: "reverse",
            uploadId: "up-ref",
            options: { ownBrand: true, agentNotes: "Fokus tekstur" },
          },
        },
      });
      expect(reverseRes.isError).toBeFalsy();

      // Rejections: Motion does not support "editorial" style
      const badMotionStyle = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "codex" },
          input: {
            menu: "motion",
            photoUploadId: "up-photo",
            videoUploadId: "up-video",
            options: { style: "editorial" },
          },
        },
      });
      expect(badMotionStyle.isError).toBe(true);

      // Rejections: openai-compatible without connectionId
      const missingConn = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "openai-compatible" },
          input: { menu: "reverse", uploadId: "up-ref" },
        },
      });
      expect(missingConn.isError).toBe(true);
      expect(JSON.stringify(missingConn.content)).toContain("connectionId");

      // Rejections: Composer preset needing @image_2 when only @image_1 supplied
      const badMapping = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "codex" },
          input: {
            menu: "composer",
            images: [{ label: "@image_1", uploadId: "up-1" }],
            preset: "matching",
          },
        },
      });
      expect(badMapping.isError).toBe(true);
      expect(JSON.stringify(badMapping.content)).toContain("@image_2");

      // Rejections: non-openai-compatible runner with connectionId
      const unexpectedConn = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "codex", connectionId: "conn-1" },
          input: { menu: "reverse", uploadId: "up-ref" },
        },
      });
      expect(unexpectedConn.isError).toBe(true);
      expect(JSON.stringify(unexpectedConn.content)).toContain("connectionId");

      // Rejections: extra unknown field rejected by strict union
      const extraField = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "codex" },
          input: { menu: "character", uploadId: "up-1", extraField: true },
        },
      });
      expect(extraField.isError).toBe(true);

      // Backend rejection propagated in Indonesian
      startMock.mockRejectedValueOnce(new Error("Model ini tidak lolos tes vision."));
      const visionFail = await client.callTool({
        name: "start_job",
        arguments: {
          runner: { runnerId: "codex" },
          input: { menu: "character", uploadId: "up-1" },
        },
      });
      expect(visionFail.isError).toBe(true);
      expect(visionFail.content).toEqual([{ type: "text", text: "Model ini tidak lolos tes vision." }]);
    } finally {
      await close();
    }
  });

  it("get_job dan cancel_job memproyeksi prompts, panels, attachments, warnings, dan menyembunyikan raw/path/kredensial", async () => {
    const doneComposerJob = {
      id: "job-done",
      number: 14,
      name: "Kampanye Musim Dingin",
      menu: "composer" as const,
      status: "done" as const,
      createdAt: "2026-12-14T00:00:00.000Z",
      finishedAt: "2026-12-14T00:00:12.000Z",
      runner: {
        runnerId: "openai-compatible" as const,
        connectionId: "conn-1",
        model: "gpt-4o",
        label: "Proxy Kantor",
        path: "/usr/local/bin/secret-cli",
        apiKey: "sk-super-secret-token-9999",
      },
      input: {
        menu: "composer" as const,
        images: [
          { label: "@image_1" as const, uploadId: "up-1" },
          { label: "@image_2" as const, uploadId: "up-2" },
        ],
        preset: "outfit" as const,
        mapping: {
          identity: "@image_1" as const,
          outfit: "@image_2" as const,
          pose: "@image_1" as const,
          background: "@image_1" as const,
          light: "@image_1" as const,
        },
      },
      uploads: [
        {
          id: "up-1",
          kind: "image" as const,
          name: "anchor.png",
          url: "/api/media/up-1",
          original: "/Users/tama/.prompt-studio/media/up-1/original.png",
        } as Upload,
        {
          id: "up-2",
          kind: "image" as const,
          name: "jacket.jpg",
          url: "/api/media/up-2",
        },
      ],
      analysis: { internalSecretField: "should-never-appear", identity: { descriptor: "person" } },
      raw: "{\"rawOutput\":\"RAW_RUNNER_TEXT\"}",
      rawOutput: "RAW_RUNNER_TEXT",
      result: {
        prompts: ["Original prompt text"],
        attachments: [
          {
            order: 1,
            label: "@image_1",
            image: { path: "/Users/tama/.prompt-studio/media/up-1/prepared.jpg", mimeType: "image/jpeg" as const },
            name: "anchor.png",
          },
          {
            order: 2,
            label: "@image_2",
            image: { path: "/Users/tama/.prompt-studio/media/up-2/prepared.jpg", mimeType: "image/png" as const },
            name: "jacket.jpg",
          },
        ],
        refusal: null,
        warnings: ["Penguncian identitas bisa lebih lemah tanpa sheet turnaround berlabel."],
        policySwaps: ["crop top → sports training shirt"],
      },
      panels: [
        {
          index: 0,
          text: "Edited final prompt text",
          edited: true,
          copiedAt: "2026-12-14T00:01:00.000Z",
          copiedHash: "0123456789abcdef",
        },
      ],
      rawEdited: true,
      usage: { inputTokens: 120, outputTokens: 45 },
      durationMs: 12000,
      attempts: 1,
      error: {
        kind: "input" as const,
        message: "Pesan aman.",
        detail: "/Users/tama/internal/diagnostic.log Bearer secret-token",
      },
    } as Job;

    const doneMotionJob: Job = {
      id: "job-motion",
      number: 15,
      menu: "motion",
      status: "done",
      createdAt: "2026-12-14T00:02:00.000Z",
      finishedAt: "2026-12-14T00:02:20.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: {
        menu: "motion",
        photoUploadId: "up-photo",
        videoUploadId: "up-video",
        options: {},
      },
      uploads: [
        { id: "up-photo", kind: "image", name: "char.png", url: "/api/media/up-photo" },
        { id: "up-video", kind: "video", name: "dance.mp4", url: "/api/media/up-video", durationSeconds: 8 },
      ],
      result: {
        prompts: ["A continuous vertical 9:16 photorealistic video clip, 24fps."],
        attachments: [
          {
            order: 1,
            label: "@image_1",
            image: { path: "/Users/tama/.prompt-studio/media/up-photo/prepared.jpg", mimeType: "image/jpeg" },
            name: "char.png",
          },
        ],
        refusal: null,
        attachmentGuide: [
          "@image_1: Lampirkan foto karakter (char.png) pertama di Google Flow.",
          "@video_1: Lampirkan video referensi asli (dance.mp4) kedua di Google Flow.",
        ],
        warnings: [],
      },
      panels: [{ index: 0, text: "A continuous vertical 9:16 photorealistic video clip, 24fps.", edited: false }],
      rawEdited: false,
    };

    const refusedJob: Job = {
      id: "job-refused",
      number: 16,
      menu: "reverse",
      status: "failed",
      createdAt: "2026-12-14T00:03:00.000Z",
      finishedAt: "2026-12-14T00:03:05.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: { menu: "reverse", uploadId: "up-ref", options: {} },
      uploads: [{ id: "up-ref", kind: "image", name: "ref.png", url: "/api/media/up-ref" }],
      result: {
        prompts: [],
        attachments: [
          {
            order: 1,
            label: "@image_1",
            image: { path: "/Users/tama/.prompt-studio/media/up-ref/prepared.jpg", mimeType: "image/jpeg" },
            name: "ref.png",
          },
        ],
        refusal: "Subjek bukan orang dewasa.",
      },
      panels: [],
      rawEdited: false,
      error: { kind: "refused", message: "Subjek bukan orang dewasa." },
    };

    const getMock = vi
      .fn<McpJobBackend["get"]>()
      .mockResolvedValueOnce(doneComposerJob)
      .mockResolvedValueOnce(doneMotionJob)
      .mockResolvedValueOnce(refusedJob)
      .mockRejectedValueOnce(new Error("Auth error with sk-leak1234567890"));

    const { client, close, backend } = await createTestHarness({ get: getMock });
    try {
      const composerResult = await client.callTool({
        name: "get_job",
        arguments: { jobId: "job-done" },
      });
      expect(composerResult.isError).toBeFalsy();
      expect(composerResult.structuredContent).toEqual({
        id: "job-done",
        number: 14,
        name: "Kampanye Musim Dingin",
        menu: "composer",
        status: "done",
        createdAt: "2026-12-14T00:00:00.000Z",
        finishedAt: "2026-12-14T00:00:12.000Z",
        runner: {
          runnerId: "openai-compatible",
          connectionId: "conn-1",
          model: "gpt-4o",
          label: "Proxy Kantor",
        },
        uploads: [
          { id: "up-1", kind: "image", name: "anchor.png" },
          { id: "up-2", kind: "image", name: "jacket.jpg" },
        ],
        prompts: ["Edited final prompt text"],
        panels: [
          {
            index: 0,
            text: "Edited final prompt text",
            edited: true,
            copiedAt: "2026-12-14T00:01:00.000Z",
            copiedHash: "0123456789abcdef",
          },
        ],
        attachments: [
          { order: 1, label: "@image_1", kind: "image", uploadId: "up-1", name: "anchor.png", mimeType: "image/jpeg" },
          { order: 2, label: "@image_2", kind: "image", uploadId: "up-2", name: "jacket.jpg", mimeType: "image/png" },
        ],
        attachmentGuide: [],
        warnings: ["Penguncian identitas bisa lebih lemah tanpa sheet turnaround berlabel."],
        policySwaps: ["crop top → sports training shirt"],
        refusal: null,
        rawEdited: true,
        usage: { inputTokens: 120, outputTokens: 45 },
        durationMs: 12000,
        attempts: 1,
        error: { kind: "input", message: "Pesan aman." },
      });

      const serialized = JSON.stringify(composerResult);
      expect(serialized).not.toContain("/Users/tama");
      expect(serialized).not.toContain("prepared.jpg");
      expect(serialized).not.toContain("sk-super-secret");
      expect(serialized).not.toContain("RAW_RUNNER_TEXT");
      expect(serialized).not.toContain("should-never-appear");
      expect(serialized).not.toContain("diagnostic.log");
      expect(serialized).not.toContain("secret-cli");

      // Motion job includes @image_1 and @video_1 in Flow attachment order without frameGrid path
      const motionResult = await client.callTool({
        name: "get_job",
        arguments: { jobId: "job-motion" },
      });
      expect(motionResult.isError).toBeFalsy();
      expect((motionResult.structuredContent as { attachments: unknown[] }).attachments).toEqual([
        { order: 1, label: "@video_1", kind: "video", uploadId: "up-video", name: "dance.mp4" },
        { order: 2, label: "@image_1", kind: "image", uploadId: "up-photo", name: "char.png" },
      ]);
      expect(JSON.stringify(motionResult)).not.toContain("/Users/tama");

      // Refused job exposes refusal and keeps attachments/prompts empty without leaking paths
      const refusedResult = await client.callTool({
        name: "get_job",
        arguments: { jobId: "job-refused" },
      });
      expect(refusedResult.isError).toBeFalsy();
      expect(refusedResult.structuredContent).toMatchObject({
        id: "job-refused",
        status: "failed",
        prompts: [],
        panels: [],
        attachments: [],
        refusal: "Subjek bukan orang dewasa.",
        error: { kind: "refused", message: "Subjek bukan orang dewasa." },
      });
      expect(JSON.stringify(refusedResult)).not.toContain("/Users/tama");

      // Error message redaction
      const failedGet = await client.callTool({
        name: "get_job",
        arguments: { jobId: "missing" },
      });
      expect(failedGet.isError).toBe(true);
      expect(failedGet.content).toEqual([{ type: "text", text: "Auth error with [REDACTED]" }]);

      // cancel_job
      const cancelled = await client.callTool({
        name: "cancel_job",
        arguments: { jobId: "job-1" },
      });
      expect(cancelled.isError).toBeFalsy();
      expect(backend.cancel).toHaveBeenCalledWith("job-1");
      expect(cancelled.structuredContent).toMatchObject({
        id: "job-1",
        status: "cancelled",
        error: { kind: "aborted", message: "Job dibatalkan." },
      });
    } finally {
      await close();
    }
  });

  it("memproyeksi fallback attachmentGuide Motion lama sesuai locale backend, mempertahankan guide tersimpan, dan memakai default kompatibel", async () => {
    const olderMotionJob: Job = {
      id: "job-motion-legacy",
      number: 22,
      menu: "motion",
      status: "done",
      createdAt: "2026-12-01T00:00:00.000Z",
      finishedAt: "2026-12-01T00:00:20.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: {
        menu: "motion",
        photoUploadId: "up-photo",
        videoUploadId: "up-video",
        options: {},
      },
      uploads: [
        { id: "up-photo", kind: "image", name: "hero.png", url: "/api/media/up-photo" },
        { id: "up-video", kind: "video", name: "move.mp4", url: "/api/media/up-video", durationSeconds: 6 },
      ],
      result: {
        prompts: ["A continuous vertical 9:16 photorealistic video clip."],
        attachments: [],
        refusal: null,
        warnings: ["Peringatan diagnostik tersimpan."],
      },
      panels: [{ index: 0, text: "A continuous vertical 9:16 photorealistic video clip.", edited: false }],
      rawEdited: false,
    };

    // Isolated projectJob caller defaults compatibly to English
    expect(projectJob(olderMotionJob).attachmentGuide).toEqual([
      "@video_1: Open the reference video (move.mp4) in Google Flow as the video to edit. Use the silent copy, because Flow may reject a video with sound.",
      "@image_1: Add the character photo (hero.png) as a reference, then paste the prompt.",
      "Flow edits videos of up to 10 seconds, or 15 seconds on paid plans.",
    ]);

    // Backend locale preference ('id' then 'en') flows through get_job & cancel_job
    let activeLocale: "en" | "id" = "id";
    const { client, close } = await createTestHarness({
      get: async () => olderMotionJob,
      cancel: async () => olderMotionJob,
      getLocale: async () => activeLocale,
    });
    try {
      const idRes = await client.callTool({ name: "get_job", arguments: { jobId: "job-motion-legacy" } });
      expect(idRes.isError).toBeFalsy();
      expect((idRes.structuredContent as { attachmentGuide: string[]; warnings: string[] }).attachmentGuide).toEqual([
        "@video_1: Buka video referensi (move.mp4) di Google Flow sebagai video yang diedit. Pakai salinan tanpa suara karena Flow bisa menolak video yang berisi suara.",
        "@image_1: Tambahkan foto karakter (hero.png) sebagai referensi, lalu tempel prompt.",
        "Flow mengedit video sampai 10 detik, atau 15 detik di paket berbayar.",
      ]);
      expect((idRes.structuredContent as { warnings: string[] }).warnings).toEqual(["Peringatan diagnostik tersimpan."]);

      activeLocale = "en";
      const enRes = await client.callTool({ name: "cancel_job", arguments: { jobId: "job-motion-legacy" } });
      expect(enRes.isError).toBeFalsy();
      expect((enRes.structuredContent as { attachmentGuide: string[] }).attachmentGuide).toEqual([
        "@video_1: Open the reference video (move.mp4) in Google Flow as the video to edit. Use the silent copy, because Flow may reject a video with sound.",
        "@image_1: Add the character photo (hero.png) as a reference, then paste the prompt.",
        "Flow edits videos of up to 10 seconds, or 15 seconds on paid plans.",
      ]);
    } finally {
      await close();
    }
  });

  it("merender attachmentGuide Motion dengan bahasa aktif meski job menyimpan guide bahasa berlawanan dan menerjemahkan error lokal di kedua bahasa", async () => {
    const oppositeGuideMotionJob: Job = {
      id: "job-motion-stale-guide",
      locale: "id",
      assemblyLocale: "en",
      warningProvenance: { computed: ["Identity may be less consistent."], analysis: [] },
      number: 25,
      menu: "motion",
      status: "done",
      createdAt: "2026-12-01T00:00:00.000Z",
      finishedAt: "2026-12-01T00:00:20.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: {
        menu: "motion",
        photoUploadId: "up-photo",
        videoUploadId: "up-video",
        options: {},
      },
      uploads: [
        { id: "up-photo", kind: "image", name: "char.png", url: "/api/media/up-photo" },
        { id: "up-video", kind: "video", name: "dance.mp4", url: "/api/media/up-video", durationSeconds: 8 },
      ],
      result: {
        prompts: ["A continuous vertical 9:16 photorealistic video clip."],
        attachments: [],
        refusal: null,
        attachmentGuide: [
          "@video_1: Buka video referensi (dance.mp4) di Google Flow sebagai video yang diedit. Pakai salinan tanpa suara karena Flow bisa menolak video yang berisi suara.",
          "@image_1: Tambahkan foto karakter (char.png) sebagai referensi, lalu tempel prompt.",
          "Flow mengedit video sampai 10 detik, atau 15 detik di paket berbayar.",
        ],
        warnings: ["Catatan model tetap."],
      },
      panels: [{ index: 0, text: "A continuous vertical 9:16 photorealistic video clip.", edited: false }],
      rawEdited: false,
    };

    let activeLocale: "en" | "id" = "en";
    const uploadMock = vi.fn<McpJobBackend["upload"]>(async () => {
      throw Object.assign(new Error("EISDIR: illegal operation on a directory"), { code: "EISDIR" });
    });
    const getMock = vi.fn<McpJobBackend["get"]>(async (jobId: string) => {
      if (jobId === "non-error-throw") throw "unexpected";
      return oppositeGuideMotionJob;
    });
    const cancelMock = vi.fn<McpJobBackend["cancel"]>(async () => oppositeGuideMotionJob);

    const { client, close } = await createTestHarness({
      upload: uploadMock,
      get: getMock,
      cancel: cancelMock,
      getLocale: async () => activeLocale,
    });
    try {
      const enGet = await client.callTool({ name: "get_job", arguments: { jobId: "job-motion-stale-guide" } });
      expect(enGet.isError).toBeFalsy();
      expect((enGet.structuredContent as { attachmentGuide: string[] }).attachmentGuide).toEqual([
        "@video_1: Open the reference video (dance.mp4) in Google Flow as the video to edit. Use the silent copy, because Flow may reject a video with sound.",
        "@image_1: Add the character photo (char.png) as a reference, then paste the prompt.",
        "Flow edits videos of up to 10 seconds, or 15 seconds on paid plans.",
      ]);
      // Internal provenance fields are stripped by MCP output schema
      expect(JSON.stringify(enGet.structuredContent)).not.toContain("assemblyLocale");
      expect(JSON.stringify(enGet.structuredContent)).not.toContain("warningProvenance");

      // Also override persisted EN guide back to ID when locale is 'id'
      activeLocale = "id";
      const enSavedMotionJob: Job = {
        ...oppositeGuideMotionJob,
        result: {
          ...oppositeGuideMotionJob.result!,
          attachmentGuide: [
            "@video_1: Open the reference video (dance.mp4) in Google Flow as the video to edit. Use the silent copy, because Flow may reject a video with sound.",
            "@image_1: Add the character photo (char.png) as a reference, then paste the prompt.",
            "Flow edits videos of up to 10 seconds, or 15 seconds on paid plans.",
          ],
        },
      };
      getMock.mockResolvedValueOnce(enSavedMotionJob);
      cancelMock.mockResolvedValueOnce(enSavedMotionJob);

      const idGet = await client.callTool({ name: "get_job", arguments: { jobId: "job-motion-stale-guide" } });
      expect((idGet.structuredContent as { attachmentGuide: string[] }).attachmentGuide).toEqual([
        "@video_1: Buka video referensi (dance.mp4) di Google Flow sebagai video yang diedit. Pakai salinan tanpa suara karena Flow bisa menolak video yang berisi suara.",
        "@image_1: Tambahkan foto karakter (char.png) sebagai referensi, lalu tempel prompt.",
        "Flow mengedit video sampai 10 detik, atau 15 detik di paket berbayar.",
      ]);
      const idCancel = await client.callTool({ name: "cancel_job", arguments: { jobId: "job-motion-stale-guide" } });
      expect((idCancel.structuredContent as { attachmentGuide: string[] }).attachmentGuide).toEqual([
        "@video_1: Buka video referensi (dance.mp4) di Google Flow sebagai video yang diedit. Pakai salinan tanpa suara karena Flow bisa menolak video yang berisi suara.",
        "@image_1: Tambahkan foto karakter (char.png) sebagai referensi, lalu tempel prompt.",
        "Flow mengedit video sampai 10 detik, atau 15 detik di paket berbayar.",
      ]);

      // Defensive relative-path / Windows-UNC / FS error localization
      const idDir = await client.callTool({ name: "upload_media", arguments: { filePath: "/tmp/some-dir" } });
      expect(idDir.isError).toBe(true);
      expect(idDir.content).toEqual([{ type: "text", text: "Path menunjuk ke folder, bukan file." }]);

      const idFallback = await client.callTool({ name: "get_job", arguments: { jobId: "non-error-throw" } });
      expect(idFallback.isError).toBe(true);
      expect(idFallback.content).toEqual([{ type: "text", text: "Status job tidak dapat diambil." }]);

      activeLocale = "en";
      const enDir = await client.callTool({ name: "upload_media", arguments: { filePath: "/tmp/some-dir" } });
      expect(enDir.isError).toBe(true);
      expect(enDir.content).toEqual([{ type: "text", text: "The path points to a folder instead of a file." }]);

      const enFallback = await client.callTool({ name: "get_job", arguments: { jobId: "non-error-throw" } });
      expect(enFallback.isError).toBe(true);
      expect(enFallback.content).toEqual([{ type: "text", text: "Could not get job status." }]);

      if (process.platform !== "win32") {
        // UNC path passes schema's isAbsoluteLocalPath check and exercises mcp-tools.ts defensive isAbsolute check
        activeLocale = "en";
        const enUnc = await client.callTool({ name: "upload_media", arguments: { filePath: "\\\\server\\share\\photo.png" } });
        expect(enUnc.isError).toBe(true);
        expect(enUnc.content).toEqual([{ type: "text", text: "The file path must be an absolute local path." }]);

        activeLocale = "id";
        const idUnc = await client.callTool({ name: "upload_media", arguments: { filePath: "\\\\server\\share\\photo.png" } });
        expect(idUnc.isError).toBe(true);
        expect(idUnc.content).toEqual([{ type: "text", text: "Path file harus berupa path absolut lokal." }]);
      }
    } finally {
      await close();
    }
  });
});
