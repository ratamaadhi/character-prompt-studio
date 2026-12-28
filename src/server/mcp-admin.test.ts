import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import sharp from "sharp";
import type { ImagegenBackend } from "./image-engine.server.ts";
import {
  ADMIN_MCP_PATHS,
  handleAdminMcp,
  registerAdminTools,
  type AdminMcpServices,
  type AdminPromptOptions,
} from "./mcp-admin.ts";
import { Service } from "./service.server.ts";
import { Store } from "./store.server.ts";
import { UrlImport } from "./url-import.server.ts";

let dir: string;
let db: Store;
let studio: Service;
let availability: Awaited<ReturnType<ImagegenBackend["availability"]>>;

const fakeImagegenBackend: ImagegenBackend = {
  availability: async () => availability,
  generate: async () => {
    throw new Error("Tidak dipanggil di test admin.");
  },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function createImageUpload(name: string, fill: string, trashed = false) {
  const bytes = await sharp({
    create: { width: 16, height: 16, channels: 3, background: fill },
  })
    .png()
    .toBuffer();
  const upload = await studio.ingest(bytes, name);
  if (trashed) {
    studio.setUploadsTrashed([upload.id], true);
  }
  return db.upload(upload.id).view;
}

async function createAdminHarness(services: AdminMcpServices = {}, callTimeoutMs?: number) {
  const seenPaths: string[] = [];
  const server = new McpServer({ name: "prompt-studio-admin-test", version: "0.1.0" });
  registerAdminTools(
    server,
    async (path, data, signal) => {
      seenPaths.push(path);
      return await handleAdminMcp(studio, path, data, {
        ...services,
        signal: services.signal ?? signal,
      });
    },
    callTimeoutMs !== undefined ? { callTimeoutMs } : undefined,
  );

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-admin-client", version: "1.0.0" });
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
  dir = mkdtempSync(join(tmpdir(), "mcp-admin-test-"));
  db = new Store(dir);
  availability = { state: "ready", version: "0.175.0" };
  studio = new Service(db, undefined, undefined, async () => fakeImagegenBackend);
});

afterEach(() => {
  delete process.env.PROMPT_STUDIO_HOSTED;
  db.db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("mcp-admin", () => {
  it("mendaftarkan 14 tool admin pada rute /admin/* tanpa field apiKey atau flag persetujuan di skema", async () => {
    const confirm = vi.fn(async () => false);
    const { client, close } = await createAdminHarness({ confirm });
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "set_runner_path",
        "reset_runner_path",
        "create_api_connection",
        "update_api_connection",
        "delete_api_connection",
        "set_imagegen_enabled",
        "set_imagegen_account",
        "update_ytdlp",
        "remove_ytdlp",
        "delete_saved_character",
        "delete_archived_jobs",
        "empty_archive",
        "delete_trash_items",
        "empty_trash",
      ]);

      for (const tool of tools) {
        expect(tool.description).toBeTruthy();
        expect(tool.outputSchema).toBeDefined();
        expect(tool.annotations?.readOnlyHint).toBe(false);
        expect(tool.annotations?.idempotentHint).toBe(false);
        const props = (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
        expect(props).not.toHaveProperty("apiKey");
        expect(props).not.toHaveProperty("confirmed");
        expect(props).not.toHaveProperty("approvalToken");
      }

      expect(tools.find((t) => t.name === "delete_api_connection")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "remove_ytdlp")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "delete_saved_character")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "delete_archived_jobs")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "empty_archive")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "delete_trash_items")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "empty_trash")?.annotations?.destructiveHint).toBe(true);
      expect(tools.find((t) => t.name === "update_ytdlp")?.annotations?.openWorldHint).toBe(true);

      // Model tidak dapat menyelipkan apiKey atau flag persetujuan.
      const extraKeyRes = await client.callTool({
        name: "create_api_connection",
        arguments: {
          name: "Test",
          baseUrl: "https://api.example.com/v1",
          defaultModel: "gpt-4o",
          apiKey: "sk-model-injected-key-9999",
        },
      });
      expect(extraKeyRes.isError).toBe(true);
      expect(confirm).not.toHaveBeenCalled();

      const bypassRes = await client.callTool({
        name: "set_imagegen_enabled",
        arguments: { enabled: false, confirmed: true },
      });
      expect(bypassRes.isError).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });

  it("memilih akun Codex untuk Generate hanya setelah konfirmasi, dan menolak akun lain", async () => {
    const createdAt = "2026-12-26T00:00:00.000Z";
    db.saveAgentAccount({ id: "codex-1", agentId: "codex", name: "Kerja", createdAt });
    db.saveAgentAccount({ id: "google-1", agentId: "antigravity", name: "Rumah", createdAt });
    const confirm = vi.fn(async (_options: AdminPromptOptions) => true);
    const setAccount = vi.spyOn(studio.imagegen, "setAccount");
    const { client, close } = await createAdminHarness({ confirm });
    const choose = (accountId: string | null) => client.callTool({ name: "set_imagegen_account", arguments: { accountId } });
    try {
      expect((await choose("google-1")).isError).toBe(true);
      expect((await choose("tidak-ada")).isError).toBe(true);
      expect(confirm).not.toHaveBeenCalled();

      expect((await choose("codex-1")).isError).toBeFalsy();
      expect(confirm.mock.calls[0]![0].message).toContain("Kerja");
      expect(setAccount).toHaveBeenLastCalledWith("codex-1");

      confirm.mockResolvedValueOnce(false);
      expect((await choose(null)).isError).toBe(true);
      expect(setAccount).toHaveBeenCalledTimes(1);
      expect((await choose(null)).isError).toBeFalsy();
      expect(setAccount).toHaveBeenLastCalledWith(undefined);
    } finally {
      await close();
    }
  });

  it("mengatur dan mereset path runner CLI secara aman tanpa membocorkan path mentah di respons", async () => {
    const confirms: AdminPromptOptions[] = [];
    const confirm = vi.fn(async (opts: AdminPromptOptions) => {
      confirms.push(opts);
      return true;
    });
    const { client, seenPaths, close } = await createAdminHarness({ confirm });
    try {
      const targetPath = join(dir, "bin", "codex-custom");
      const setRes = await client.callTool({
        name: "set_runner_path",
        arguments: { runnerId: "codex", path: targetPath },
      });
      expect(setRes.isError).toBeFalsy();
      expect(setRes.structuredContent).toEqual({ runnerId: "codex", hasManualPath: true });
      expect(JSON.stringify(setRes)).not.toContain(targetPath);
      expect(db.runnerPaths().codex).toBe(targetPath);

      const resetRes = await client.callTool({
        name: "reset_runner_path",
        arguments: { runnerId: "codex" },
      });
      expect(resetRes.isError).toBeFalsy();
      expect(resetRes.structuredContent).toEqual({ runnerId: "codex", hasManualPath: false });
      expect(db.runnerPaths().codex).toBeUndefined();

      expect(seenPaths).toEqual([ADMIN_MCP_PATHS.runnerPathSet, ADMIN_MCP_PATHS.runnerPathReset]);
      expect(confirms[0]?.detail).toContain(targetPath);
      expect(confirms[1]?.detail).toContain(targetPath);
    } finally {
      await close();
    }
  });

  it("membuat, memperbarui (jaga key pada origin sama, wajib key baru jika origin berubah), dan menghapus koneksi API tanpa membocorkan key", async () => {
    const confirmCalls: AdminPromptOptions[] = [];
    const credentialCalls: AdminPromptOptions[] = [];
    const secret1 = "sk-rahasia-satu-123456";
    const secretRotated = "custom-token-rotated-8888";
    const secret2 = "sk-rahasia-dua-654321";
    const keysToReturn = [secret1, secretRotated, secret2];

    const services: AdminMcpServices = {
      confirm: vi.fn(async (opts) => {
        confirmCalls.push(opts);
        return true;
      }),
      requestCredential: vi.fn(async (opts) => {
        credentialCalls.push(opts);
        return keysToReturn.shift() ?? null;
      }),
    };

    const { client, close } = await createAdminHarness(services);
    try {
      // 1. Create: wajib requestCredential, key tidak pernah muncul di confirm maupun respons.
      const createdRes = await client.callTool({
        name: "create_api_connection",
        arguments: {
          name: "OpenAI Utama",
          baseUrl: "https://api.openai.com/v1/",
          defaultModel: "gpt-4o",
        },
      });
      expect(createdRes.isError).toBeFalsy();
      const created = createdRes.structuredContent as { id: string; baseUrl: string; maskedKey: string };
      expect(created.baseUrl).toBe("https://api.openai.com/v1");
      expect(created.maskedKey).toBe("sk-…3456");
      expect(JSON.stringify(createdRes)).not.toContain(secret1);
      expect(JSON.stringify(confirmCalls[0])).not.toContain(secret1);
      expect(db.connection(created.id).apiKey).toBe(secret1);
      expect(credentialCalls).toHaveLength(1);

      // 2. Update same-origin (ubah nama, model, dan path): key lama dipertahankan tanpa requestCredential.
      const sameOriginRes = await client.callTool({
        name: "update_api_connection",
        arguments: {
          connectionId: created.id,
          name: "OpenAI v2",
          baseUrl: "https://api.openai.com/v2",
          defaultModel: "gpt-4.1",
        },
      });
      expect(sameOriginRes.isError).toBeFalsy();
      expect(sameOriginRes.structuredContent).toMatchObject({
        id: created.id,
        name: "OpenAI v2",
        baseUrl: "https://api.openai.com/v2",
        defaultModel: "gpt-4.1",
        maskedKey: "sk-…3456",
      });
      expect(credentialCalls).toHaveLength(1);
      expect(db.connection(created.id).apiKey).toBe(secret1);

      // 2b. Update same-origin dengan replaceApiKey=true -> wajib requestCredential untuk rotasi key
      const rotatedRes = await client.callTool({
        name: "update_api_connection",
        arguments: {
          connectionId: created.id,
          replaceApiKey: true,
        },
      });
      expect(rotatedRes.isError).toBeFalsy();
      expect(rotatedRes.structuredContent).toMatchObject({
        id: created.id,
        maskedKey: "…8888",
      });
      expect(credentialCalls).toHaveLength(2);
      expect(db.connection(created.id).apiKey).toBe(secretRotated);

      // 3. Update changing origin: wajib requestCredential meskipun replaceApiKey=false.
      const diffOriginRes = await client.callTool({
        name: "update_api_connection",
        arguments: {
          connectionId: created.id,
          baseUrl: "https://openrouter.ai/api/v1",
          replaceApiKey: false,
        },
      });
      expect(diffOriginRes.isError).toBeFalsy();
      expect(diffOriginRes.structuredContent).toMatchObject({
        id: created.id,
        baseUrl: "https://openrouter.ai/api/v1",
        maskedKey: "sk-…4321",
      });
      expect(credentialCalls).toHaveLength(3);
      expect(JSON.stringify(diffOriginRes)).not.toContain(secret2);
      expect(JSON.stringify(confirmCalls[3])).not.toContain(secret2);
      expect(db.connection(created.id).apiKey).toBe(secret2);

      // 4. Delete connection.
      const delRes = await client.callTool({
        name: "delete_api_connection",
        arguments: { connectionId: created.id },
      });
      expect(delRes.isError).toBeFalsy();
      expect(delRes.structuredContent).toEqual({ deleted: true, connectionId: created.id });
      expect(() => db.connection(created.id)).toThrow();
    } finally {
      await close();
    }
  });

  it("mengatur Generate gambar, memperbarui/menghapus yt-dlp, menghapus karakter, dan menghapus sampah dengan perlindungan D32", async () => {
    // Seed yt-dlp lokal via UrlImport stub
    const fakeStatus = { installed: true, system: false, version: "2026.12.01", checkedAt: "2026-12-14T00:00:00.000Z", path: "/secret/bin/yt-dlp" };
    let ytdlpInstalled = true;
    let ytdlpVersion = "2026.12.01";
    const mockUrlImport = {
      status: vi.fn(async () =>
        ytdlpInstalled
          ? { ...fakeStatus, version: ytdlpVersion }
          : { installed: false },
      ),
      update: vi.fn(async () => {
        ytdlpVersion = "2026.12.14";
        return true;
      }),
      remove: vi.fn(async () => {
        ytdlpInstalled = false;
      }),
    } as unknown as UrlImport;
    (studio as { urlImport: UrlImport }).urlImport = mockUrlImport;

    // Seed uploads & references
    const freeTrash = await createImageUpload("bebas.png", "#112233", true);
    const jobTrash = await createImageUpload("dipakai-job.png", "#445566", true);
    const charTrash = await createImageUpload("dipakai-karakter.png", "#778899", true);
    const activeUpload = await createImageUpload("aktif.png", "#abcdef", false);

    db.createJob({
      id: "job-ref",
      menu: "character",
      status: "done",
      createdAt: "2026-12-14T00:00:00.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: { menu: "character", uploadId: jobTrash.id, options: {} },
      uploads: [jobTrash],
      panels: [],
      rawEdited: false,
    });
    db.saveCharacter({
      id: "char-1",
      name: "Nala",
      identity: "young woman with wavy hair",
      sourceUpload: charTrash,
      basePrompt: "base",
      sheetPrompt: "sheet",
      createdAt: "2026-12-14T00:00:00.000Z",
    });

    const confirm = vi.fn(async () => true);
    const { client, close } = await createAdminHarness({ confirm });
    try {
      // Toggle imagegen
      const igRes = await client.callTool({ name: "set_imagegen_enabled", arguments: { enabled: false } });
      expect(igRes.isError).toBeFalsy();
      expect(igRes.structuredContent).toMatchObject({ enabled: false, ready: false });

      // Update yt-dlp (no path leaked)
      const upYtdlp = await client.callTool({ name: "update_ytdlp", arguments: {} });
      expect(upYtdlp.isError).toBeFalsy();
      expect(upYtdlp.structuredContent).toEqual({
        updated: true,
        status: {
          hosted: false,
          installed: true,
          system: false,
          version: "2026.12.14",
          checkedAt: "2026-12-14T00:00:00.000Z",
        },
      });
      expect(JSON.stringify(upYtdlp)).not.toContain("/secret/bin/yt-dlp");

      // Remove yt-dlp
      const rmYtdlp = await client.callTool({ name: "remove_ytdlp", arguments: {} });
      expect(rmYtdlp.isError).toBeFalsy();
      expect(rmYtdlp.structuredContent).toEqual({
        removed: true,
        status: { hosted: false, installed: false },
      });

      // Delete selected trash including one a job used; media outside Sampah stays
      const delTrash = await client.callTool({
        name: "delete_trash_items",
        arguments: { uploadIds: [freeTrash.id, jobTrash.id, activeUpload.id] },
      });
      expect(delTrash.isError).toBeFalsy();
      expect(delTrash.structuredContent).toEqual({
        deleted: expect.arrayContaining([freeTrash.id, jobTrash.id]),
        rejected: [{ id: activeUpload.id, name: "aktif.png", reason: "Move this media to Trash before deleting it." }],
      });
      expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ detail: expect.stringContaining("is used in JOB 001 and will be marked as deleted there") }), expect.anything());
      expect(existsSync(join(dir, "media", freeTrash.id))).toBe(false);
      expect(existsSync(join(dir, "media", jobTrash.id))).toBe(false);

      // Empty trash when remaining trash item is still referenced by Saved Character -> protected
      const emptyProtected = await client.callTool({ name: "empty_trash", arguments: {} });
      expect(emptyProtected.isError).toBeFalsy();
      expect(emptyProtected.structuredContent).toEqual({
        deleted: [],
        rejected: [{ id: charTrash.id, name: "dipakai-karakter.png", reason: "Used by saved character Nala" }],
      });

      // Delete saved character -> now charTrash is no longer referenced, so empty_trash deletes it
      const delChar = await client.callTool({ name: "delete_saved_character", arguments: { characterId: "char-1" } });
      expect(delChar.isError).toBeFalsy();
      expect(delChar.structuredContent).toEqual({ deleted: true, characterId: "char-1", name: "Nala" });
      expect(() => db.character("char-1")).toThrow();

      const emptyAfter = await client.callTool({ name: "empty_trash", arguments: {} });
      expect(emptyAfter.isError).toBeFalsy();
      expect(emptyAfter.structuredContent).toEqual({
        deleted: [charTrash.id],
        rejected: [],
      });
      expect(existsSync(join(dir, "media", charTrash.id))).toBe(false);
    } finally {
      await close();
    }
  });

  it("menghapus permanen job Arsip hanya setelah dikonfirmasi", async () => {
    const photo = await createImageUpload("foto.png", "#112233");
    for (const id of ["one", "two", "active"]) {
      db.createJob({
        id, menu: "character", status: "done", createdAt: "2026-12-23T00:00:00.000Z", runner: { runnerId: "codex", label: "Codex" },
        input: { menu: "character", uploadId: photo.id, options: {} }, uploads: [photo], panels: [], rawEdited: false,
      });
    }
    studio.setArchived(["one", "two"], true);
    const confirm = vi.fn(async () => false);
    const { client, close } = await createAdminHarness({ confirm });
    const jobIds = () => db.jobs().map((job) => job.id).sort();
    try {
      expect((await client.callTool({ name: "delete_archived_jobs", arguments: { jobIds: ["one"] } })).isError).toBe(true);
      expect(jobIds()).toEqual(["active", "one", "two"]);

      // Nothing deletable: the reason comes back without asking.
      confirm.mockClear();
      const outside = await client.callTool({ name: "delete_archived_jobs", arguments: { jobIds: ["active"] } });
      expect(outside.structuredContent).toEqual({ deleted: [], rejected: [{ id: "active", number: 3, reason: "Move this job to Archive before deleting it." }], trashedUploadIds: [] });
      expect(confirm).not.toHaveBeenCalled();

      confirm.mockResolvedValue(true);
      const one = await client.callTool({ name: "delete_archived_jobs", arguments: { jobIds: ["one"] } });
      expect(one.structuredContent).toEqual({ deleted: ["one"], rejected: [], trashedUploadIds: [] });
      const rest = await client.callTool({ name: "empty_archive", arguments: {} });
      expect(rest.structuredContent).toEqual({ deleted: ["two"], rejected: [], trashedUploadIds: [] });
      expect(jobIds()).toEqual(["active"]);
      expect(existsSync(join(dir, "media", photo.id))).toBe(true);
    } finally {
      await close();
    }
  });

  it("gagal tertutup pada konfirmasi negatif, non-boolean, error, abort, dan kredensial kosong/hilang", async () => {
    const conn = db.saveConnection({
      name: "Koneksi Lama",
      baseUrl: "https://api.openai.com/v1",
      defaultModel: "gpt-4o",
      apiKey: "sk-lama-999999",
    });
    const trash = await createImageUpload("tunggu.png", "#123456", true);
    db.saveCharacter({
      id: "char-neg",
      name: "Mina",
      identity: "woman",
      sourceUpload: trash,
      basePrompt: "b",
      sheetPrompt: "s",
      createdAt: "2026-12-14T00:00:00.000Z",
    });

    // 1. Tanpa services.confirm -> semua ditolak
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.runnerPathSet, { runnerId: "codex", path: "/usr/local/bin/codex" }, {}),
    ).rejects.toThrow(/Konfirmasi lokal tidak tersedia/);
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.characterDelete, { characterId: "char-neg" }, {}),
    ).rejects.toThrow(/Konfirmasi lokal tidak tersedia/);
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.trashEmpty, {}, {}),
    ).rejects.toThrow(/Konfirmasi lokal tidak tersedia/);

    // 2. confirm=false / truthy non-boolean ("true", 1) / throws -> gagal tertutup
    for (const badReturn of [false, "true", 1, null, undefined] as unknown as boolean[]) {
      await expect(
        handleAdminMcp(
          studio,
          ADMIN_MCP_PATHS.characterDelete,
          { characterId: "char-neg" },
          { confirm: async () => badReturn },
        ),
      ).rejects.toThrow(/tidak disetujui/);
    }
    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.imagegenSetEnabled,
        { enabled: false },
        {
          confirm: async () => {
            throw new Error("Dialog crash");
          },
        },
      ),
    ).rejects.toThrow(/gagal atau dibatalkan/);

    // 3. Abort signal membatalkan sebelum eksekusi
    const ac = new AbortController();
    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.connectionDelete,
        { connectionId: conn.id },
        {
          signal: ac.signal,
          confirm: async () => {
            ac.abort(new Error("Dibatalkan oleh klien"));
            return true;
          },
        },
      ),
    ).rejects.toThrow();

    // 4. Missing or null requestCredential untuk create / ganti origin -> gagal tertutup
    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.connectionCreate,
        { name: "Baru", baseUrl: "https://api.example.com/v1", defaultModel: "m1" },
        { confirm: async () => true },
      ),
    ).rejects.toThrow(/Input kredensial lokal tidak tersedia/);

    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.connectionUpdate,
        { connectionId: conn.id, baseUrl: "https://other.example.com/v1" },
        { confirm: async () => true, requestCredential: async () => "   " },
      ),
    ).rejects.toThrow(/dibatalkan atau kosong/);

    // Pastikan tidak ada state yang berubah
    expect(db.runnerPaths().codex).toBeUndefined();
    expect(db.character("char-neg").name).toBe("Mina");
    expect(db.connection(conn.id).baseUrl).toBe("https://api.openai.com/v1");
    expect((await studio.imagegen.getStatus(false)).enabled).toBe(true);
    expect(existsSync(join(dir, "media", trash.id))).toBe(true);
  });

  it("menolak konfirmasi yang kedaluwarsa (timeout maupun melewati approvalTtlMs) dan menolak replay persetujuan", async () => {
    const trash = await createImageUpload("expiry.png", "#654321", true);
    db.saveCharacter({
      id: "char-exp",
      name: "Sora",
      identity: "man",
      sourceUpload: trash,
      basePrompt: "b",
      sheetPrompt: "s",
      createdAt: "2026-12-14T00:00:00.000Z",
    });

    // 1. Timeout saat menunggu confirm (meskipun callback akhirnya resolve true)
    const danglingConfirm = deferred<boolean>();
    let confirmSignalAborted = false;
    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.characterDelete,
        { characterId: "char-exp" },
        {
          confirmTimeoutMs: 25,
          confirm: (_opts, signal) => {
            signal?.addEventListener("abort", () => {
              confirmSignalAborted = true;
            });
            return danglingConfirm.promise;
          },
        },
      ),
    ).rejects.toThrow(/melewati batas waktu/);
    expect(confirmSignalAborted).toBe(true);
    danglingConfirm.resolve(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(db.character("char-exp").name).toBe("Sora");

    // 2. Clock melewati approvalTtlMs saat confirm mengembalikan true
    let clock = 1_000;
    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.characterDelete,
        { characterId: "char-exp" },
        {
          approvalTtlMs: 500,
          now: () => clock,
          confirm: async () => {
            clock += 600;
            return true;
          },
        },
      ),
    ).rejects.toThrow(/kedaluwarsa/);
    expect(db.character("char-exp").name).toBe("Sora");

    // 3. Replay: panggilan pertama disetujui, panggilan kedua dengan argumen sama wajib meminta konfirmasi baru
    let count = 0;
    const confirmReplay = vi.fn(async () => {
      count += 1;
      return count === 1;
    });
    const first = await handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.imagegenSetEnabled,
      { enabled: false },
      { confirm: confirmReplay },
    );
    expect(first).toMatchObject({ enabled: false });
    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.imagegenSetEnabled,
        { enabled: false },
        { confirm: confirmReplay },
      ),
    ).rejects.toThrow(/tidak disetujui/);
    expect(confirmReplay).toHaveBeenCalledTimes(2);
  });

  it("menolak mutasi bila snapshot target berubah saat menunggu konfirmasi dan aman di bawah callback konkuren", async () => {
    const uploadA = await createImageUpload("a.png", "#102030", true);
    const uploadB = await createImageUpload("b.png", "#302010", true);
    const uploadChar = await createImageUpload("char-src.png", "#223344", false);
    const conn = db.saveConnection({
      name: "Awal",
      baseUrl: "https://api.openai.com/v1",
      defaultModel: "gpt-4o",
      apiKey: "sk-awal-123456",
    });
    db.saveCharacter({
      id: "char-race",
      name: "Kuro",
      identity: "cat",
      sourceUpload: uploadChar,
      basePrompt: "b",
      sheetPrompt: "s",
      createdAt: "2026-12-14T00:00:00.000Z",
    });

    // 1. Snapshot mismatch pada trash delete: uploadA direferensikan job saat confirm tertunda -> gagal tertutup
    const dTrash = deferred<boolean>();
    const pendingTrash = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.trashDelete,
      { uploadIds: [uploadA.id] },
      { confirm: () => dTrash.promise },
    );
    await Promise.resolve();
    db.createJob({
      id: "job-midflight",
      menu: "character",
      status: "done",
      createdAt: "2026-12-14T00:00:00.000Z",
      runner: { runnerId: "codex", label: "Codex" },
      input: { menu: "character", uploadId: uploadA.id, options: {} },
      uploads: [uploadA],
      panels: [],
      rawEdited: false,
    });
    dTrash.resolve(true);
    await expect(pendingTrash).rejects.toThrow(/berubah saat menunggu konfirmasi/);
    expect(existsSync(join(dir, "media", uploadA.id))).toBe(true);

    // 2. Snapshot mismatch pada empty_trash: file baru masuk Sampah saat confirm tertunda -> tidak ikut terhapus
    const dEmpty = deferred<boolean>();
    const pendingEmpty = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.trashEmpty,
      {},
      { confirm: () => dEmpty.promise },
    );
    await Promise.resolve();
    const uploadC = await createImageUpload("c.png", "#998877", true);
    dEmpty.resolve(true);
    await expect(pendingEmpty).rejects.toThrow(/berubah saat menunggu konfirmasi/);
    expect(existsSync(join(dir, "media", uploadB.id))).toBe(true);
    expect(existsSync(join(dir, "media", uploadC.id))).toBe(true);

    // 3. Snapshot mismatch pada update_api_connection saat menunggu requestCredential
    const dCred = deferred<string | null>();
    const pendingCredUpdate = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.connectionUpdate,
      { connectionId: conn.id, baseUrl: "https://openrouter.ai/api/v1" },
      { confirm: async () => true, requestCredential: () => dCred.promise },
    );
    await Promise.resolve();
    db.saveConnection({
      id: conn.id,
      name: "Diubah Saat Ketik Key",
      baseUrl: "https://api.openai.com/v1",
      defaultModel: "gpt-4o",
    });
    dCred.resolve("sk-baru-cred-123456");
    await expect(pendingCredUpdate).rejects.toThrow(/berubah saat memasukkan kredensial/);

    // 4. Concurrency pada dua callback paralel yang menargetkan resource sama:
    //    hanya satu yang boleh lolos, yang kedua harus gagal tertutup karena snapshot berubah / hilang.
    const c1 = deferred<boolean>();
    const c2 = deferred<boolean>();
    const p1 = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.characterDelete,
      { characterId: "char-race" },
      { confirm: () => c1.promise },
    );
    const p2 = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.characterDelete,
      { characterId: "char-race" },
      { confirm: () => c2.promise },
    );
    c1.resolve(true);
    c2.resolve(true);
    const charResults = await Promise.allSettled([p1, p2]);
    expect(charResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(charResults.filter((r) => r.status === "rejected")).toHaveLength(1);

    // 5. Concurrency antara update_connection dan delete_connection pada koneksi yang sama
    const u1 = deferred<boolean>();
    const u2 = deferred<boolean>();
    const upPromise = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.connectionUpdate,
      { connectionId: conn.id, name: "Diubah" },
      { confirm: () => u1.promise },
    );
    const delPromise = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.connectionDelete,
      { connectionId: conn.id },
      { confirm: () => u2.promise },
    );
    u1.resolve(true);
    u2.resolve(true);
    const connResults = await Promise.allSettled([upPromise, delPromise]);
    expect(connResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(connResults.filter((r) => r.status === "rejected")).toHaveLength(1);

    // 6. Concurrency pada set_runner_path
    const r1 = deferred<boolean>();
    const r2 = deferred<boolean>();
    const rp1 = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.runnerPathSet,
      { runnerId: "claude-code", path: "/usr/local/bin/claude-a" },
      { confirm: () => r1.promise },
    );
    const rp2 = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.runnerPathSet,
      { runnerId: "claude-code", path: "/usr/local/bin/claude-b" },
      { confirm: () => r2.promise },
    );
    r1.resolve(true);
    r2.resolve(true);
    const runnerResults = await Promise.allSettled([rp1, rp2]);
    expect(runnerResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(runnerResults.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(db.runnerPaths()["claude-code"]).toBe("/usr/local/bin/claude-a");

    // 7. Concurrency pada set_imagegen_enabled dan create_api_connection
    const ig1 = deferred<boolean>();
    const ig2 = deferred<boolean>();
    const igRes = await Promise.allSettled([
      handleAdminMcp(studio, ADMIN_MCP_PATHS.imagegenSetEnabled, { enabled: false }, { confirm: () => ig1.promise }),
      handleAdminMcp(studio, ADMIN_MCP_PATHS.imagegenSetEnabled, { enabled: false }, { confirm: () => ig2.promise }),
    ].map((p, i) => {
      if (i === 1) {
        ig1.resolve(true);
        ig2.resolve(true);
      }
      return p;
    }));
    expect(igRes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(igRes.filter((r) => r.status === "rejected")).toHaveLength(1);

    const cc1 = deferred<boolean>();
    const cc2 = deferred<boolean>();
    const ccP1 = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.connectionCreate,
      { name: "Satu", baseUrl: "https://one.example.com/v1", defaultModel: "m1" },
      { confirm: () => cc1.promise, requestCredential: async () => "sk-one-123456" },
    );
    const ccP2 = handleAdminMcp(
      studio,
      ADMIN_MCP_PATHS.connectionCreate,
      { name: "Dua", baseUrl: "https://two.example.com/v1", defaultModel: "m2" },
      { confirm: () => cc2.promise, requestCredential: async () => "sk-two-654321" },
    );
    await new Promise((r) => setTimeout(r, 10));
    cc1.resolve(true);
    cc2.resolve(true);
    const ccRes = await Promise.allSettled([ccP1, ccP2]);
    expect(ccRes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(ccRes.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("menyamarkan rahasia dan path internal pada pesan error serta menolak operasi terlarang", async () => {
    const rogueSecret = "custom-rahasia-error-bocoran-7777";
    process.env.PROMPT_STUDIO_HOSTED = "1";
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.ytdlpUpdate, {}, { confirm: async () => true }),
    ).rejects.toThrow(/mode hosted/);
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.ytdlpRemove, {}, { confirm: async () => true }),
    ).rejects.toThrow(/mode hosted/);
    delete process.env.PROMPT_STUDIO_HOSTED;

    // yt-dlp dikelola sistem ditolak sebelum confirm
    const systemConfirm = vi.fn(async () => true);
    (studio as { urlImport: UrlImport }).urlImport = {
      status: async () => ({ installed: true, system: true, version: "2026.12.01", path: "/usr/bin/yt-dlp" }),
    } as unknown as UrlImport;
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.ytdlpUpdate, {}, { confirm: systemConfirm }),
    ).rejects.toThrow(/dikelola sistem/);
    await expect(
      handleAdminMcp(studio, ADMIN_MCP_PATHS.ytdlpRemove, {}, { confirm: systemConfirm }),
    ).rejects.toThrow(/dikelola sistem/);
    expect(systemConfirm).not.toHaveBeenCalled();

    // Path tidak dikenal ditolak
    await expect(
      handleAdminMcp(studio, "/admin/unknown", {}, { confirm: async () => true }),
    ).rejects.toThrow(/tidak dikenal/);

    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.connectionUpdate,
        { connectionId: "env", name: "X" },
        { confirm: async () => true },
      ),
    ).rejects.toThrow(/Koneksi env/);

    await expect(
      handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.connectionDelete,
        { connectionId: "env" },
        { confirm: async () => true },
      ),
    ).rejects.toThrow(/Koneksi env/);

    // Error yang melempar path storeDir & key baru harus disamarkan.
    let errMsg = "";
    try {
      await handleAdminMcp(
        studio,
        ADMIN_MCP_PATHS.connectionCreate,
        { name: "LeakTest", baseUrl: "https://api.example.com/v1", defaultModel: "gpt-4o" },
        {
          requestCredential: async () => rogueSecret,
          confirm: async () => {
            throw new Error(`Gagal menulis ke ${join(dir, "connections.json")} dengan ${rogueSecret}`);
          },
        },
      );
    } catch (error) {
      errMsg = error instanceof Error ? error.message : String(error);
    }
    expect(errMsg).not.toContain(rogueSecret);
    expect(errMsg).not.toContain(dir);
  });
});
