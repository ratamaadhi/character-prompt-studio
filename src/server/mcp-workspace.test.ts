import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import type { RunnerAdapter } from "../core/runner/types.ts";
import { THUMBNAIL_SIDE } from "../lib/media-url.ts";
import {
  WORKSPACE_MCP_PATHS,
  handleWorkspaceMcp,
  registerWorkspaceTools,
  resolveWorkspaceMediaFile,
  type WorkspaceMediaHandler,
} from "./mcp-workspace.ts";
import { Service } from "./service.server.ts";
import { Store } from "./store.server.ts";

const sampleCharacterAnalysis = {
  species: "human" as const,
  human: {
    age: "mid-20s",
    ethnicityLook: null,
    descriptor: "woman",
    pronoun: "she" as const,
    skinTone: "warm tan",
    skinTexture: null,
    hair: "shoulder-length dark wavy hair",
    face: "oval face, brown eyes, soft brows",
    makeup: null,
    build: "average build",
  },
  animal: null,
  pose: "standing relaxed, arms at sides, looking toward camera",
  heldItem: null,
  clothing: "cream linen shirt and navy trousers",
  wornItems: null,
  noteChanges: null,
  environment: "plain studio backdrop with soft daylight",
  refusal: null,
};

const sampleComposerAnalysis = {
  identity: {
    descriptor: "woman",
    pronoun: "she",
    identityString: "mid-20s woman with warm tan skin",
    traitString: "average build, shoulder-length dark hair",
    referenceType: "photo" as const,
  },
  variants: [
    {
      poseLead: "standing relaxed",
      poseDetail: "feet shoulder-width apart, calm gaze",
      camera: "eye-level medium shot",
    },
  ],
  outfit: ["a cream linen shirt", "navy tailored trousers"],
  scene: {
    verb: "features" as const,
    objects: ["a sunlit concrete wall"],
  },
  light: {
    description: "soft afternoon window light",
    grade: "natural neutral grade",
  },
  direction: "",
  warnings: [],
  refusal: null,
};

const sampleReverseAnalysis = {
  kind: "photo" as const,
  format: "vertical 2:3",
  medium: "candid street fashion photograph",
  anchors: ["high-contrast afternoon shadow", "grainy film feel", "warm amber highlights"],
  style: {
    composition: "centered full-body framing with generous headroom",
    camera: "eye-level medium-full shot, slight depth of field",
    lighting: "hard side sunlight casting crisp shadows",
    color: "warm amber tones with muted shadows",
    texture: "subtle 35mm film grain",
    mood: "effortless urban calm",
  },
  subject: {
    description: "young adult with short dark hair",
    appearances: [
      {
        location: "center frame",
        pose: "walking forward mid-stride",
        expression: "relaxed neutral gaze",
        box: [200, 150, 750, 900],
      },
    ],
  },
  outfit: [
    {
      description: "oversized charcoal wool coat",
      locations: ["worn by the subject"],
      boxes: [[220, 260, 730, 700]],
    },
  ],
  elements: [
    {
      kind: "prop" as const,
      description: "leather crossbody bag",
      locations: ["at left hip"],
      boxes: [[320, 450, 480, 620]],
    },
  ],
  scene: "quiet brick sidewalk beside an old storefront",
  text: [
    {
      content: "ATELIER",
      role: "brand" as const,
      placement: "painted on storefront glass behind subject",
      typography: "serif uppercase white lettering",
      box: [100, 120, 250, 180],
    },
  ],
  layout: "",
  avoid: ["extra limbs"],
  direction: "",
  warnings: [],
  refusal: null,
};

async function waitUntil(predicate: () => boolean) {
  for (let i = 0; i < 100 && !predicate(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(predicate()).toBe(true);
}

async function createWorkspaceHarness(options: {
  adapter?: RunnerAdapter;
  media?: WorkspaceMediaHandler;
  withSecretConnection?: boolean;
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mcp-workspace-test-"));
  const db = new Store(dir);
  if (options.withSecretConnection) {
    db.saveConnection({
      name: "Proxy Rahasia",
      baseUrl: "https://proxy.example.test/v1",
      defaultModel: "vision-model",
      apiKey: "sk-secret-key-987654321",
    });
  }
  const adapter: RunnerAdapter =
    options.adapter ?? {
      id: "codex",
      invoke: async () => ({ output: sampleCharacterAnalysis }),
    };
  const studio = new Service(
    db,
    () => adapter,
    async () => [{ id: "gpt-5", label: "GPT-5" }],
    async () => ({
      availability: async () => ({ state: "ready", version: "0.180.0" }),
      generate: async () => {
        throw new Error("not used");
      },
    }),
  );

  const server = new McpServer({ name: "prompt-studio-workspace-test", version: "0.1.0" });
  const callSpy = vi.fn((path: string, data: object) => handleWorkspaceMcp(studio, path, data));
  if (options.media) {
    registerWorkspaceTools(server, callSpy, options.media);
  } else {
    registerWorkspaceTools(server, callSpy);
  }

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "workspace-test-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    dir,
    db,
    studio,
    client,
    callSpy,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
      db.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("MCP Phase 3 workspace tools", () => {
  it("mendaftarkan seluruh tool workspace non-destruktif dengan skema valid dan deskripsi bahasa Indonesia", async () => {
    const { client, close } = await createWorkspaceHarness();
    try {
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name);

      expect(names).toEqual([
        "get_job_analysis",
        "edit_panel_text",
        "update_job_analysis",
        "regenerate_job_slot",
        "preview_composer_analysis",
        "regenerate_composer_draft",
        "get_reverse_parts",
        "set_reverse_parts",
        "refine_reverse_part",
        "list_jobs",
        "rename_job",
        "archive_jobs",
        "duplicate_job",
        "list_gallery",
        "get_media_item",
        "trash_media",
        "list_saved_characters",
        "get_saved_character",
        "save_character",
        "rename_saved_character",
        "list_runners",
        "get_settings",
        "test_runner_vision",
        "preview_media",
        "export_media",
      ]);

      // Ensure unique /workspace/* paths across registry
      const pathValues = Object.values(WORKSPACE_MCP_PATHS);
      expect(new Set(pathValues).size).toBe(pathValues.length);
      for (const path of pathValues) {
        expect(path.startsWith("/workspace/")).toBe(true);
      }

      // No destructive/admin tools registered
      for (const tool of tools) {
        expect(tool.description).toBeTruthy();
        expect(tool.outputSchema).toBeDefined();
        expect(tool.annotations?.destructiveHint).toBe(false);
      }
      expect(names).not.toContain("delete_uploads");
      expect(names).not.toContain("delete_character");
      expect(names).not.toContain("save_connection");
      expect(names).not.toContain("save_runner_path");
    } finally {
      await close();
    }
  });

  it("mengedit job Karakter, Composer, dan Reverse lewat Service tanpa membocorkan raw/path/kredensial", async () => {
    let mode: "character" | "composer" | "reverse" | "slot-char" | "draft-comp" | "refine-rev" = "character";
    const adapter: RunnerAdapter = {
      id: "codex",
      invoke: async (req) => {
        if (mode === "character") return { output: sampleCharacterAnalysis };
        if (mode === "slot-char") return { output: { pose: "sitting on wooden stool, hands resting on knees", refusal: null } };
        if (mode === "composer") return { output: sampleComposerAnalysis };
        if (mode === "draft-comp") return { output: { outfit: ["a sage green utility jacket", "white sneakers"], refusal: null } };
        if (mode === "reverse") return { output: sampleReverseAnalysis };
        expect(req.images).toEqual([]);
        return { output: { text: "burgundy trench coat", warnings: ["Disesuaikan menjadi frasa ringkas."] } };
      },
    };

    const { studio, client, close } = await createWorkspaceHarness({ adapter, withSecretConnection: true });
    try {
      const pngBytes = await sharp({
        create: { width: 640, height: 960, channels: 3, background: "#446688" },
      })
        .png()
        .toBuffer();
      const upload = await studio.ingest(pngBytes, "model.png");

      // 1. Character job: start -> get_job_analysis -> edit_panel_text -> update_job_analysis -> regenerate_job_slot
      mode = "character";
      const { jobId: charJobId } = studio.start({
        runner: { runnerId: "codex" },
        input: { menu: "character", uploadId: upload.id, options: {} },
      });
      await waitUntil(() => studio.db.job(charJobId).status === "done");

      const analysisRes = await client.callTool({
        name: "get_job_analysis",
        arguments: { jobId: charJobId },
      });
      expect(analysisRes.isError).toBeFalsy();
      expect(analysisRes.structuredContent).toMatchObject({
        jobId: charJobId,
        menu: "character",
        status: "done",
        rawEdited: false,
      });
      const initialAnalysis = (analysisRes.structuredContent as { analysis: typeof sampleCharacterAnalysis }).analysis;
      expect(initialAnalysis.clothing).toBe("cream linen shirt and navy trousers");

      const panelEditRes = await client.callTool({
        name: "edit_panel_text",
        arguments: { jobId: charJobId, index: 0, text: "Custom base prompt text" },
      });
      expect(panelEditRes.isError).toBeFalsy();
      expect(panelEditRes.structuredContent).toMatchObject({
        id: charJobId,
        rawEdited: true,
        prompts: expect.arrayContaining(["Custom base prompt text"]),
      });

      const updatedAnalysis = {
        ...initialAnalysis,
        clothing: "black turtleneck sweater and grey wool trousers",
      };
      const updateRes = await client.callTool({
        name: "update_job_analysis",
        arguments: { jobId: charJobId, analysis: updatedAnalysis },
      });
      expect(updateRes.isError).toBeFalsy();
      expect(updateRes.structuredContent).toMatchObject({
        id: charJobId,
        rawEdited: false,
      });
      expect(JSON.stringify(updateRes.structuredContent)).toContain("black turtleneck sweater");

      mode = "slot-char";
      const regenRes = await client.callTool({
        name: "regenerate_job_slot",
        arguments: { jobId: charJobId, slot: "pose" },
      });
      expect(regenRes.isError).toBeFalsy();
      expect(JSON.stringify(regenRes.structuredContent)).toContain("sitting on wooden stool");

      // Invalid panel edit (empty text) rejected on tool side
      const badPanel = await client.callTool({
        name: "edit_panel_text",
        arguments: { jobId: charJobId, index: 0, text: "   " },
      });
      expect(badPanel.isError).toBe(true);

      // 2. Composer job: preview_composer_analysis & regenerate_composer_draft
      mode = "composer";
      const { jobId: compJobId } = studio.start({
        runner: { runnerId: "codex" },
        input: {
          menu: "composer",
          images: [{ label: "@image_1", uploadId: upload.id }],
          preset: "matching",
          mapping: { identity: "@image_1" },
        },
      });
      await waitUntil(() => studio.db.job(compJobId).status === "done");

      const previewDraftRes = await client.callTool({
        name: "preview_composer_analysis",
        arguments: {
          jobId: compJobId,
          analysis: { ...sampleComposerAnalysis, outfit: ["a red cropped jacket"] },
        },
      });
      expect(previewDraftRes.isError).toBeFalsy();
      expect((previewDraftRes.structuredContent as { prompts: string[] }).prompts[0]).toContain("red cropped jacket");
      // Original job untouched
      expect(studio.db.job(compJobId).panels[0]?.text).not.toContain("red cropped jacket");

      mode = "draft-comp";
      const regenDraftRes = await client.callTool({
        name: "regenerate_composer_draft",
        arguments: {
          jobId: compJobId,
          slot: "outfit",
          analysis: sampleComposerAnalysis,
        },
      });
      expect(regenDraftRes.isError).toBeFalsy();
      expect(
        (regenDraftRes.structuredContent as { analysis: { outfit: string[] } }).analysis.outfit,
      ).toEqual(["a sage green utility jacket", "white sneakers"]);

      // 3. Reverse job: get_reverse_parts -> refine_reverse_part -> set_reverse_parts
      mode = "reverse";
      const { jobId: revJobId } = studio.start({
        runner: { runnerId: "codex" },
        input: { menu: "reverse", uploadId: upload.id, options: {} },
      });
      await waitUntil(() => studio.db.job(revJobId).status === "done");

      const partsRes = await client.callTool({
        name: "get_reverse_parts",
        arguments: { jobId: revJobId },
      });
      expect(partsRes.isError).toBeFalsy();
      const partsPayload = partsRes.structuredContent as { parts: Array<{ id: string }>; overlay: boolean };
      expect(partsPayload.overlay).toBe(true);
      expect(partsPayload.parts.some((p) => p.id === "outfit:0")).toBe(true);

      mode = "refine-rev";
      const refineRes = await client.callTool({
        name: "refine_reverse_part",
        arguments: { jobId: revJobId, partId: "outfit:0", text: "jas panjang warna merah marun" },
      });
      expect(refineRes.isError).toBeFalsy();
      expect(refineRes.structuredContent).toEqual({
        text: "burgundy trench coat",
        warnings: ["Disesuaikan menjadi frasa ringkas."],
      });

      const setPartsRes = await client.callTool({
        name: "set_reverse_parts",
        arguments: {
          jobId: revJobId,
          parts: { "outfit:0": { mode: "custom", text: "burgundy trench coat" } },
        },
      });
      expect(setPartsRes.isError).toBeFalsy();
      const setPartsJob = setPartsRes.structuredContent as { prompts: string[]; panels: Array<{ index: number; text: string }> };
      expect(setPartsJob.panels).toHaveLength(3);
      expect(setPartsJob.prompts[1]).toContain("burgundy trench coat");
      expect(setPartsJob.prompts[2]).toContain("burgundy trench coat");

      // Tool-side validation rejects custom mode without text and invalid part id
      const badPartSetting = await client.callTool({
        name: "set_reverse_parts",
        arguments: {
          jobId: revJobId,
          parts: { "outfit:0": { mode: "custom", text: "  " } },
        },
      });
      expect(badPartSetting.isError).toBe(true);

      const badPartId = await client.callTool({
        name: "set_reverse_parts",
        arguments: {
          jobId: revJobId,
          parts: { "invalid:0": { mode: "keep" } },
        },
      });
      expect(badPartId.isError).toBe(true);
    } finally {
      await close();
    }
  });

  it("mengelola Galeri/Sampah reversibel, Riwayat/Arsip, dan Karakter Tersimpan tanpa path atau URL internal", async () => {
    const adapter: RunnerAdapter = {
      id: "codex",
      invoke: async () => ({ output: sampleCharacterAnalysis }),
    };
    const { dir, studio, client, close } = await createWorkspaceHarness({ adapter });
    try {
      const imgA = await sharp({ create: { width: 400, height: 600, channels: 3, background: "#112233" } })
        .png()
        .toBuffer();
      const imgB = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#445566" } })
        .jpeg()
        .toBuffer();

      const uploadA = await studio.ingest(imgA, "hero-a.png");
      const uploadB = await studio.ingest(imgB, "extra-b.jpg");

      const { jobId } = studio.start({
        runner: { runnerId: "codex" },
        input: { menu: "character", uploadId: uploadA.id, options: {} },
      });
      await waitUntil(() => studio.db.job(jobId).status === "done");

      // Saved characters: save -> list -> get -> rename
      const savedRes = await client.callTool({
        name: "save_character",
        arguments: { jobId, name: "  Nala  " },
      });
      expect(savedRes.isError).toBeFalsy();
      const savedChar = savedRes.structuredContent as { id: string; name: string; sourceUpload: { id: string } };
      expect(savedChar.name).toBe("Nala");
      expect(savedChar.sourceUpload.id).toBe(uploadA.id);
      expect(JSON.stringify(savedRes)).not.toContain("/api/media/");
      expect(JSON.stringify(savedRes)).not.toContain(dir);

      const listCharsRes = await client.callTool({
        name: "list_saved_characters",
        arguments: { query: "nala" },
      });
      expect(listCharsRes.isError).toBeFalsy();
      expect((listCharsRes.structuredContent as { items: unknown[] }).items).toHaveLength(1);

      const renameCharRes = await client.callTool({
        name: "rename_saved_character",
        arguments: { characterId: savedChar.id, name: "Nala Baru" },
      });
      expect(renameCharRes.isError).toBeFalsy();
      expect((renameCharRes.structuredContent as { name: string }).name).toBe("Nala Baru");

      const getCharRes = await client.callTool({
        name: "get_saved_character",
        arguments: { characterId: savedChar.id },
      });
      expect(getCharRes.isError).toBeFalsy();
      expect((getCharRes.structuredContent as { name: string }).name).toBe("Nala Baru");

      // Gallery & Trash reversible actions
      const galleryRes = await client.callTool({
        name: "list_gallery",
        arguments: { trashed: false, query: "hero", kind: "image", sort: "lastUsed" },
      });
      expect(galleryRes.isError).toBeFalsy();
      const galleryPayload = galleryRes.structuredContent as {
        trashed: boolean;
        total: number;
        items: Array<{ id: string; usedBy: { jobs: unknown[]; characters: unknown[] } }>;
      };
      expect(galleryPayload.total).toBe(1);
      expect(galleryPayload.items[0]?.id).toBe(uploadA.id);
      expect(galleryPayload.items[0]?.usedBy.jobs).toHaveLength(1);
      expect(galleryPayload.items[0]?.usedBy.characters).toHaveLength(1);
      expect(JSON.stringify(galleryRes)).not.toContain("/api/media/");
      expect(JSON.stringify(galleryRes)).not.toContain(dir);

      const trashRes = await client.callTool({
        name: "trash_media",
        arguments: { uploadIds: [uploadB.id], trashed: true },
      });
      expect(trashRes.isError).toBeFalsy();
      expect(trashRes.structuredContent).toEqual({ changedIds: [uploadB.id], trashed: true });

      const itemRes = await client.callTool({
        name: "get_media_item",
        arguments: { uploadId: uploadB.id },
      });
      expect(itemRes.isError).toBeFalsy();
      expect(itemRes.structuredContent).toMatchObject({
        inTrash: true,
        availableForUse: false,
        item: { id: uploadB.id, name: "extra-b.jpg" },
      });

      const restoreRes = await client.callTool({
        name: "trash_media",
        arguments: { uploadIds: [uploadB.id], trashed: false },
      });
      expect(restoreRes.isError).toBeFalsy();
      expect(restoreRes.structuredContent).toEqual({ changedIds: [uploadB.id], trashed: false });

      // History & Archive: rename_job, archive_jobs, list_jobs, duplicate_job
      const renameJobRes = await client.callTool({
        name: "rename_job",
        arguments: { jobId, name: "Pemotretan Studio" },
      });
      expect(renameJobRes.isError).toBeFalsy();
      expect(renameJobRes.structuredContent).toEqual({ jobId, name: "Pemotretan Studio" });

      const tooLongName = await client.callTool({
        name: "rename_job",
        arguments: { jobId, name: "A".repeat(65) },
      });
      expect(tooLongName.isError).toBe(true);

      const archiveRes = await client.callTool({
        name: "archive_jobs",
        arguments: { jobIds: [jobId], archived: true },
      });
      expect(archiveRes.isError).toBeFalsy();
      expect(archiveRes.structuredContent).toEqual({ changedIds: [jobId], archived: true });

      const activeList = await client.callTool({
        name: "list_jobs",
        arguments: { archived: false },
      });
      expect((activeList.structuredContent as { total: number }).total).toBe(0);

      const archivedList = await client.callTool({
        name: "list_jobs",
        arguments: { archived: true, query: "pemotretan" },
      });
      expect((archivedList.structuredContent as { total: number; items: Array<{ id: string }> }).total).toBe(1);
      expect(JSON.stringify(archivedList)).not.toContain("/api/media/");

      const dupRes = await client.callTool({
        name: "duplicate_job",
        arguments: { jobId, requestId: "dup-req-1" },
      });
      expect(dupRes.isError).toBeFalsy();
      const dupId = (dupRes.structuredContent as { jobId: string }).jobId;
      expect(dupId).not.toBe(jobId);

      // Idempotent duplicate replay returns same jobId
      const dupReplay = await client.callTool({
        name: "duplicate_job",
        arguments: { jobId, requestId: "dup-req-1" },
      });
      expect((dupReplay.structuredContent as { jobId: string }).jobId).toBe(dupId);

      await waitUntil(() => studio.db.job(dupId).status !== "running");
    } finally {
      await close();
    }
  });

  it("menyediakan list_runners, get_settings baca-saja, dan test_runner_vision tanpa path atau API key", async () => {
    const visionAdapter: RunnerAdapter = {
      id: "openai-compatible",
      invoke: async () => ({
        output: {
          background_color: "blue",
          shapes: [
            { shape: "circle", color: "red", position: "left" },
            { shape: "square", color: "yellow", position: "right" },
          ],
          description: "Blue background with red circle left and yellow square right",
        },
        meta: { structuredMode: "json_schema" },
      }),
    };

    const { dir, db, client, close } = await createWorkspaceHarness({
      adapter: visionAdapter,
      withSecretConnection: true,
    });
    try {
      db.setRunnerPath("codex", "/usr/local/bin/custom-codex-secret");
      const conn = db.views()[0]!;

      const runnersRes = await client.callTool({
        name: "list_runners",
        arguments: { refresh: true },
      });
      expect(runnersRes.isError).toBeFalsy();
      const runnersText = JSON.stringify(runnersRes);
      expect(runnersText).not.toContain("/usr/local/bin/custom-codex-secret");
      expect(runnersText).not.toContain("sk-secret-key-987654321");
      expect(runnersText).not.toContain('"path"');
      expect(runnersText).not.toContain('"manualPath"');

      const settingsRes = await client.callTool({
        name: "get_settings",
        arguments: {},
      });
      expect(settingsRes.isError).toBeFalsy();
      const settingsPayload = settingsRes.structuredContent as {
        connections: Array<{ maskedKey: string }>;
        ffmpeg: Record<string, unknown>;
        imagegen: { enabled: boolean; state: string };
        ytdlp: Record<string, unknown>;
      };
      expect(settingsPayload.connections[0]?.maskedKey).toBe("sk-…4321");
      expect(settingsPayload.ffmpeg).not.toHaveProperty("ffmpegPath");
      expect(settingsPayload.ffmpeg).not.toHaveProperty("ffprobePath");
      expect(settingsPayload.ytdlp).not.toHaveProperty("path");
      expect(settingsPayload.imagegen.state).toBe("ready");
      expect(JSON.stringify(settingsRes)).not.toContain("sk-secret-key-987654321");
      expect(JSON.stringify(settingsRes)).not.toContain(dir);

      const visionRes = await client.callTool({
        name: "test_runner_vision",
        arguments: { runnerId: "openai-compatible", connectionId: conn.id, model: "vision-model" },
      });
      expect(visionRes.isError).toBeFalsy();
      expect(visionRes.structuredContent).toMatchObject({ passed: true });

      // Invalid runner selection rejected on tool side
      const badVision = await client.callTool({
        name: "test_runner_vision",
        arguments: { runnerId: "openai-compatible" },
      });
      expect(badVision.isError).toBe(true);
    } finally {
      await close();
    }
  });

  it("mendukung backend lookup preview_media dan handler biner opsional untuk preview/export tanpa membocorkan path", async () => {
    const { dir, db, studio, client, close } = await createWorkspaceHarness();
    try {
      const pngBytes = await sharp({ create: { width: 1600, height: 800, channels: 3, background: "#aa5522" } })
        .png()
        .toBuffer();
      const imageUpload = await studio.ingest(pngBytes, "wide-photo.png");

      const fakeVideoPath = join(dir, "sample-clip.mp4");
      writeFileSync(fakeVideoPath, "MP4_BYTES");
      db.putUpload({
        view: {
          id: "vid-1",
          kind: "video",
          name: "sample-clip.mp4",
          url: "/api/media/vid-1",
          sha256: "deadbeef".repeat(8),
          durationSeconds: 5,
        },
        original: fakeVideoPath,
        mime: "video/mp4",
      });

      // Backend lookup helper resolves internal path only for server callers
      const resolved = await resolveWorkspaceMediaFile(studio, { uploadId: imageUpload.id, variant: "preview" });
      expect(resolved.file.mime).toBe("image/webp");
      expect(resolved.fileName).toBe("wide-photo-preview.webp");
      expect(resolved.file.path).toContain(dir);

      // Without binary handler: preview_media uses /workspace/media/lookup and omits raw paths
      const lookupRes = await client.callTool({
        name: "preview_media",
        arguments: { uploadId: imageUpload.id },
      });
      expect(lookupRes.isError).toBeFalsy();
      expect(lookupRes.structuredContent).toMatchObject({
        uploadId: imageUpload.id,
        variant: "preview",
        fileName: "wide-photo-preview.webp",
        mimeType: "image/webp",
        hasImageContent: false,
      });
      expect(JSON.stringify(lookupRes)).not.toContain(dir);
      expect(JSON.stringify(lookupRes)).not.toContain("/api/media/");

      // Video previews use the gallery's poster variant, without requiring ffmpeg in this unit test.
      const media = vi.spyOn(studio, "media").mockResolvedValueOnce(resolved.file);
      const videoPreviewRes = await client.callTool({
        name: "preview_media",
        arguments: { uploadId: "vid-1" },
      });
      expect(videoPreviewRes.isError).toBeFalsy();
      expect(videoPreviewRes.structuredContent).toMatchObject({ uploadId: "vid-1", mimeType: "image/webp", variant: "preview" });
      expect(media).toHaveBeenCalledWith("vid-1", THUMBNAIL_SIDE);
      media.mockRestore();

      // Video original lookup succeeds without image content
      const videoOriginalRes = await client.callTool({
        name: "preview_media",
        arguments: { uploadId: "vid-1", variant: "original" },
      });
      expect(videoOriginalRes.isError).toBeFalsy();
      expect(videoOriginalRes.structuredContent).toMatchObject({
        uploadId: "vid-1",
        variant: "original",
        mimeType: "video/mp4",
        hasImageContent: false,
      });

      // export_media without binary handler fails cleanly without touching disk
      const noExportHandler = await client.callTool({
        name: "export_media",
        arguments: { uploadId: imageUpload.id, destination: "/tmp/exported-photo.png" },
      });
      expect(noExportHandler.isError).toBe(true);
      expect(JSON.stringify(noExportHandler.content)).toContain("handler biner");
    } finally {
      await close();
    }

    // With binary media handler (3rd param)
    const mediaHandler = vi.fn<WorkspaceMediaHandler>(async (operation, input) => {
      if (operation === "preview") {
        return {
          uploadId: input.uploadId,
          variant: input.variant ?? "preview",
          fileName: "hero-preview.webp",
          mimeType: "image/webp",
          data: Buffer.from("webp-bytes").toString("base64"),
          size: 10,
          width: 1280,
          height: 640,
        };
      }
      return {
        exported: true,
        uploadId: input.uploadId,
        variant: input.variant ?? "original",
        fileName: "hero.png",
        mimeType: "image/png",
        size: 1234,
        destination: input.destination,
        internalPath: "/Users/secret/path/original.png",
      };
    });

    const binaryHarness = await createWorkspaceHarness({ media: mediaHandler });
    try {
      const previewRes = await binaryHarness.client.callTool({
        name: "preview_media",
        arguments: { uploadId: "up-1" },
      });
      expect(previewRes.isError).toBeFalsy();
      expect(mediaHandler).toHaveBeenCalledWith("preview", { uploadId: "up-1", variant: "preview" }, expect.any(AbortSignal));
      expect(previewRes.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: "image",
            mimeType: "image/webp",
            data: Buffer.from("webp-bytes").toString("base64"),
          }),
        ]),
      );
      expect(previewRes.structuredContent).toMatchObject({
        uploadId: "up-1",
        variant: "preview",
        hasImageContent: true,
        mimeType: "image/webp",
      });

      // Relative destination rejected on tool side
      const badDest = await binaryHarness.client.callTool({
        name: "export_media",
        arguments: { uploadId: "up-1", destination: "relative/out.png" },
      });
      expect(badDest.isError).toBe(true);

      const exportRes = await binaryHarness.client.callTool({
        name: "export_media",
        arguments: { uploadId: "up-1", destination: "/tmp/out.png", variant: "original" },
      });
      expect(exportRes.isError).toBeFalsy();
      expect(mediaHandler).toHaveBeenLastCalledWith("export", {
        uploadId: "up-1",
        variant: "original",
        destination: "/tmp/out.png",
      }, expect.any(AbortSignal));
      expect(exportRes.structuredContent).toEqual({
        exported: true,
        uploadId: "up-1",
        variant: "original",
        fileName: "hero.png",
        mimeType: "image/png",
        size: 1234,
      });
      expect(JSON.stringify(exportRes)).not.toContain("/Users/secret");
      expect(JSON.stringify(exportRes)).not.toContain("/tmp/out.png");
    } finally {
      await binaryHarness.close();
    }
  });

  it("menolak path /workspace/* tidak dikenal dan menormalisasi error Zod", async () => {
    const { studio, close } = await createWorkspaceHarness();
    try {
      await expect(handleWorkspaceMcp(studio, "/workspace/unknown", {})).rejects.toThrow(
        "Operasi workspace MCP tidak dikenal",
      );
      await expect(handleWorkspaceMcp(studio, WORKSPACE_MCP_PATHS.jobRename, { jobId: "" })).rejects.toThrow(
        /ID job wajib diisi/,
      );
    } finally {
      await close();
    }
  });

  it("memproyeksi fallback attachmentGuide Motion lama sesuai locale aktif dan menjaga hasil proyeksi server di workspace tools", async () => {
    const { db, studio, client, close } = await createWorkspaceHarness();
    try {
      db.putUpload({
        view: { id: "photo-1", kind: "image", name: "hero.png", url: "/api/media/photo-1" },
        original: "/tmp/hero.png",
        mime: "image/jpeg",
        prepared: { path: "/tmp/hero.png", mimeType: "image/jpeg" },
      });
      db.putUpload({
        view: { id: "video-1", kind: "video", name: "dance.mp4", url: "/api/media/video-1", durationSeconds: 5 },
        original: "/tmp/dance.mp4",
        mime: "video/mp4",
      });
      db.createJob({
        id: "motion-legacy",
        menu: "motion",
        status: "done",
        createdAt: "2026-12-01T00:00:00.000Z",
        runner: { runnerId: "codex", label: "Codex" },
        input: { menu: "motion", photoUploadId: "photo-1", videoUploadId: "video-1", options: {} },
        uploads: [
          { id: "photo-1", kind: "image", name: "hero.png", url: "/api/media/photo-1" },
          { id: "video-1", kind: "video", name: "dance.mp4", url: "/api/media/video-1", durationSeconds: 5 },
        ],
        result: {
          prompts: ["Motion prompt"],
          attachments: [],
          refusal: null,
          warnings: ["Diagnostik lama."],
        },
        panels: [{ index: 0, text: "Motion prompt", edited: false }],
        rawEdited: false,
      });

      // English (default) via server + client workspace tools preserves attachments, warnings, and fallback guide
      const enEdit = await client.callTool({
        name: "edit_panel_text",
        arguments: { jobId: "motion-legacy", index: 0, text: "Edited motion prompt" },
      });
      expect(enEdit.isError).toBeFalsy();
      expect(enEdit.structuredContent).toMatchObject({
        attachments: [
          { order: 1, label: "@image_1", kind: "image", uploadId: "photo-1", name: "hero.png" },
          { order: 2, label: "@video_1", kind: "video", uploadId: "video-1", name: "dance.mp4" },
        ],
        warnings: ["Diagnostik lama."],
        attachmentGuide: [
          "@image_1: Attach the character photo (hero.png) first in Google Flow to lock the character's identity.",
          "@video_1: Attach the original reference video (dance.mp4) second in Google Flow for motion. Use the video itself instead of the 3×3 analysis grid.",
        ],
      });

      // Switch app locale to Indonesian and re-read via edit_panel_text
      db.setAppLocale("id");
      const idEdit = await client.callTool({
        name: "edit_panel_text",
        arguments: { jobId: "motion-legacy", index: 0, text: "Edited motion prompt 2" },
      });
      expect(idEdit.isError).toBeFalsy();
      expect((idEdit.structuredContent as { attachmentGuide: string[] }).attachmentGuide).toEqual([
        "@image_1: Lampirkan foto karakter (hero.png) pertama di Google Flow sebagai anchor yang dikunci.",
        "@video_1: Lampirkan video referensi asli (dance.mp4) kedua di Google Flow sebagai referensi gerak (jangan lampirkan grid frame 3x3 hasil analisis).",
      ]);
    } finally {
      await close();
    }
  });

  it("merender attachmentGuide Motion dengan bahasa aktif meski guide bahasa berlawanan tersimpan dan menjaga EN setelah regenerasi pada update_job_analysis", async () => {
    const { db, client, close } = await createWorkspaceHarness({
      adapter: {
        id: "codex",
        invoke: async () => ({
          output: {
            direction: "add rim light",
            refusal: null,
          },
        }),
      },
    });
    try {
      db.putUpload({
        view: { id: "photo-1", kind: "image", name: "hero.png", url: "/api/media/photo-1" },
        original: "/tmp/hero.png",
        mime: "image/jpeg",
        prepared: { path: "/tmp/hero.png", mimeType: "image/jpeg" },
      });
      db.putUpload({
        view: { id: "video-1", kind: "video", name: "dance.mp4", url: "/api/media/video-1", durationSeconds: 5 },
        original: "/tmp/dance.mp4",
        mime: "video/mp4",
      });

      // Motion job with persisted Indonesian attachmentGuide while app locale is English
      db.createJob({
        id: "motion-stale-guide",
        locale: "id",
        menu: "motion",
        status: "done",
        createdAt: "2026-12-01T00:00:00.000Z",
        runner: { runnerId: "codex", label: "Codex" },
        input: { menu: "motion", photoUploadId: "photo-1", videoUploadId: "video-1", options: {} },
        uploads: [
          { id: "photo-1", kind: "image", name: "hero.png", url: "/api/media/photo-1" },
          { id: "video-1", kind: "video", name: "dance.mp4", url: "/api/media/video-1", durationSeconds: 5 },
        ],
        analysis: {
          identity: "young adult woman",
          pronoun: "she",
          skinTone: "warm tan",
          bodyProportions: "average build",
          motion: "turns and waves",
          expression: "smiles",
          outfit: "linen shirt",
          clothDynamics: "shirt sleeves",
          environment: "studio",
          lighting: "soft daylight",
          camera: "static, no zoom, no pan",
          objectBoundMotion: false,
          strippedReferenceItems: [],
          variants: [],
          direction: "",
          refusal: null,
        },
        result: {
          prompts: ["Motion prompt"],
          attachments: [],
          refusal: null,
          attachmentGuide: [
            "@image_1: Lampirkan foto karakter (hero.png) pertama di Google Flow sebagai anchor yang dikunci.",
            "@video_1: Lampirkan video referensi asli (dance.mp4) kedua di Google Flow sebagai referensi gerak (jangan lampirkan grid frame 3x3 hasil analisis).",
          ],
          warnings: [],
        },
        panels: [{ index: 0, text: "Motion prompt", edited: false }],
        rawEdited: false,
      });

      const enMotionPanel = await client.callTool({
        name: "edit_panel_text",
        arguments: { jobId: "motion-stale-guide", index: 0, text: "Updated motion prompt" },
      });
      expect(enMotionPanel.isError).toBeFalsy();
      expect((enMotionPanel.structuredContent as { attachmentGuide: string[] }).attachmentGuide).toEqual([
        "@image_1: Attach the character photo (hero.png) first in Google Flow to lock the character's identity.",
        "@video_1: Attach the original reference video (dance.mp4) second in Google Flow for motion. Use the video itself instead of the 3×3 analysis grid.",
      ]);

      // Composer job created in ID -> regenerated in EN -> manual update_job_analysis in ID keeps EN
      db.createJob({
        id: "comp-id-regen-en",
        locale: "id",
        menu: "composer",
        status: "done",
        createdAt: "2026-12-01T00:00:00.000Z",
        runner: { runnerId: "codex", label: "Codex" },
        input: {
          menu: "composer",
          images: [{ label: "@image_1", uploadId: "photo-1" }],
          preset: "matching",
          mapping: { identity: "@image_1" },
        },
        uploads: [{ id: "photo-1", kind: "image", name: "hero.png", url: "/api/media/photo-1" }],
        analysis: { ...sampleComposerAnalysis, warnings: ["Catatan model ID."] },
        result: {
          prompts: ["Composer prompt"],
          attachments: [],
          refusal: null,
          warnings: ["Catatan model ID.", "Penguncian identitas bisa lebih lemah tanpa sheet turnaround berlabel."],
        },
        panels: [{ index: 0, text: "Composer prompt", edited: false }],
        rawEdited: false,
      });

      expect(db.appLocale()).toBe("en");
      const regenRes = await client.callTool({
        name: "regenerate_job_slot",
        arguments: { jobId: "comp-id-regen-en", slot: "direction" },
      });
      expect(regenRes.isError).toBeFalsy();
      expect((regenRes.structuredContent as { warnings: string[] }).warnings).toEqual([
        "Catatan model ID.",
        "Identity may be less consistent without a labeled turnaround sheet.",
      ]);

      db.setAppLocale("id");
      const longOutfit = Array.from({ length: 90 }, (_, i) => `garment${i}`).join(" ");
      const updateRes = await client.callTool({
        name: "update_job_analysis",
        arguments: {
          jobId: "comp-id-regen-en",
          analysis: {
            ...sampleComposerAnalysis,
            direction: "add rim light",
            outfit: [longOutfit],
            warnings: ["Catatan model ID."],
          },
        },
      });
      expect(updateRes.isError).toBeFalsy();
      expect((updateRes.structuredContent as { warnings: string[] }).warnings).toEqual([
        "Catatan model ID.",
        "Identity may be less consistent without a labeled turnaround sheet.",
        "Block Outfit was trimmed to 80 words; secondary details were removed.",
      ]);
      expect(JSON.stringify(updateRes.structuredContent)).not.toContain("assemblyLocale");
      expect(JSON.stringify(updateRes.structuredContent)).not.toContain("warningProvenance");
    } finally {
      await close();
    }
  });
});
