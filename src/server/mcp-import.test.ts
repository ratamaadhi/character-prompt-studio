import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import * as openpgp from "openpgp";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeFakeYtdlp } from "../core/media/__fixtures__/fake-ytdlp.ts";
import {
  handleImportMcp,
  registerImportTools,
  type McpCall,
  type McpImportServices,
} from "./mcp-import.ts";
import { Service } from "./service.server.ts";
import { Store } from "./store.server.ts";
import { UrlImport } from "./url-import.server.ts";

// WebCodecs and real ffprobe are covered by the packaged smoke tests. Here the MP4 header
// represents the output of the selection stub, and the 18-second input is the smoke fixture.
const shortMp4 = Buffer.from([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]);
const longMp4 = Buffer.from(readFileSync(new URL("../../scripts/mcp-smoke/selection.mp4.base64", import.meta.url), "utf8"), "base64");

vi.mock(import("../core/media/frames.ts"), async (original) => {
  const frames = await original();
  return {
    ...frames,
    // The fake yt-dlp accepts --ffmpeg-location without launching an encoder.
    async resolveBinary(...args: Parameters<typeof frames.resolveBinary>) {
      return args[0] === "ffmpeg" ? join(binDir, "ffmpeg") : frames.resolveBinary(...args);
    },
    async probeVideo(path: string) {
      const bytes = await readFile(path);
      if (bytes.equals(longMp4)) return { duration: 18, width: 160, height: 120 };
      if (bytes.equals(shortMp4)) return { duration: 2, width: 160, height: 120 };
      throw new Error("Fixture video tidak dikenal.");
    },
  };
});

let dir: string;
let binDir: string;
let db: Store;
let service: Service;
let jpeg: Buffer;
let launcher: string;

async function createHarness(options: {
  confirm?: McpImportServices["confirm"];
  selectMedia?: McpImportServices["selectMedia"];
  fetchImpl?: typeof fetch;
} = {}) {
  const fetchMock =
    options.fetchImpl ??
    (vi.fn(async () => new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg" } })) as typeof fetch);
  const importer = new UrlImport(db, (...args) => service.ingest(...args), {
    dir: binDir,
    fetch: fetchMock,
  });
  Object.defineProperty(service, "urlImport", { value: importer, configurable: true });

  const confirm = options.confirm ?? vi.fn(async () => false);
  const selectMedia =
    options.selectMedia ??
    vi.fn(async (input) => {
      await writeFile(input.output, input.kind === "frame" ? jpeg : shortMp4);
    });
  const services: McpImportServices = { confirm, selectMedia };

  const call: McpCall = async <T>(path: string, data: FormData | object, signal?: AbortSignal) => {
    if (data instanceof FormData) throw new Error("FormData tidak didukung.");
    return (await handleImportMcp(service, path, data, { ...services, ...(signal ? { signal } : {}) })) as T;
  };

  const server = new McpServer({ name: "prompt-studio-import-test", version: "0.1.0" });
  registerImportTools(server, call, { getLocale: () => db.appLocale() });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    confirm,
    selectMedia,
    fetchMock,
    importer,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "mcp-import-test-"));
  binDir = join(dir, "bin");
  mkdirSync(binDir, { recursive: true });
  db = new Store(dir);
  service = new Service(db);
  jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: "red" } }).jpeg().toBuffer();
  writeFileSync(join(binDir, "image"), jpeg);
  writeFileSync(join(binDir, "short.mp4"), shortMp4);
  writeFileSync(join(binDir, "long.mp4"), longMp4);

  launcher = await writeFakeYtdlp(
    binDir,
    `const fs=require('node:fs'), path=require('node:path'), a=process.argv.slice(2);
if (process.env.FAKE_WAIT) { setTimeout(()=>{}, 15000); return; }
if (a.includes('--dump-json')) {
  fs.writeFileSync(path.join(__dirname, 'last-url.txt'), a[a.length - 1]);
  if (process.env.FAKE_JSON) { console.log(process.env.FAKE_JSON); return; }
  console.log(JSON.stringify({ id: 'single', thumbnail: 'https://example.com/thumb.jpg' }));
  return;
}
const outTemplate = a[a.indexOf('-o') + 1];
const itemIdx = a[a.indexOf('--playlist-items') + 1];
const sourceName = itemIdx === '2' ? 'long.mp4' : itemIdx === '3' ? 'short.mp4' : 'image';
const ext = sourceName.endsWith('.mp4') ? 'mp4' : 'heic';
fs.copyFileSync(path.join(__dirname, sourceName), outTemplate.replace('%(ext)s', ext));
console.log('progress: 75%');
`,
  );
  writeFileSync(join(binDir, "yt-dlp.json"), JSON.stringify({ version: "2026.12.12", checkedAt: new Date().toISOString() }));
});

afterEach(() => {
  delete process.env.PROMPT_STUDIO_HOSTED;
  delete process.env.FAKE_JSON;
  delete process.env.FAKE_WAIT;
  db.db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("MCP import tools & handleImportMcp", () => {
  it("mendaftarkan semua tool impor dengan deskripsi bahasa Indonesia dan outputSchema", async () => {
    const { client, close } = await createHarness();
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "start_url_import",
        "get_url_import_progress",
        "get_url_import_thumbnail",
        "download_url_import_item",
        "finish_url_import",
        "cancel_url_import",
        "inspect_local_video",
        "select_local_video",
      ]);
      for (const tool of tools) {
        expect(tool.description).toBeTruthy();
        expect(tool.outputSchema).toBeDefined();
      }
      expect(tools.find((t) => t.name === "inspect_local_video")?.annotations?.readOnlyHint).toBe(true);
    } finally {
      await close();
    }
  });

  it("membuang parameter pelacak URL, tidak meminta konfirmasi jika yt-dlp sudah ada, dan menyimpan metadata tanpa field internal", async () => {
    const { client, confirm, close } = await createHarness();
    try {
      const started = await client.callTool({
        name: "start_url_import",
        arguments: { url: "https://www.instagram.com/p/ABC123/?igsh=tracker&utm_source=ig&img_index=2" },
      });
      expect(started.isError).toBeFalsy();
      expect(confirm).not.toHaveBeenCalled();

      const startOut = started.structuredContent as { sessionId: string; url: string; items: Array<{ index: number }> };
      expect(startOut.url).toBe("https://www.instagram.com/p/ABC123/?img_index=2");
      expect(startOut.items).toHaveLength(1);

      const downloaded = await client.callTool({
        name: "download_url_import_item",
        arguments: { sessionId: startOut.sessionId, index: 1 },
      });
      expect(downloaded.isError).toBeFalsy();
      expect(downloaded.structuredContent).toMatchObject({
        sessionId: startOut.sessionId,
        index: 1,
        kind: "image",
        mimeType: "image/jpeg",
        needsClipForVideoSlot: false,
      });

      const finished = await client.callTool({
        name: "finish_url_import",
        arguments: { sessionId: startOut.sessionId, index: 1 },
      });
      expect(finished.isError).toBeFalsy();
      expect(finished.structuredContent).toMatchObject({
        kind: "image",
        name: "instagram.com-single.jpg",
        origin: { kind: "url", url: "https://www.instagram.com/p/ABC123/?img_index=2" },
      });

      const serialized = JSON.stringify(finished);
      expect(serialized).not.toContain("/api/media/");
      expect(serialized).not.toContain(dir);
      expect(existsSync(join(dir, "tmp", "import", startOut.sessionId))).toBe(false);
    } finally {
      await close();
    }
  });

  it("meminta persetujuan pemasangan awal yt-dlp hanya saat dibutuhkan dan tidak mencoba ulang bila ditolak", async () => {
    rmSync(launcher);
    const confirm = vi.fn(async () => false);
    const { client, fetchMock, close } = await createHarness({ confirm });
    try {
      const denied = await client.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/post" },
      });
      expect(denied.isError).toBe(true);
      expect(JSON.stringify(denied.content)).toContain("cancelled");
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });

  it("memverifikasi tanda tangan yt-dlp saat pemasangan awal disetujui dan menolak biner yang tidak terverifikasi", async () => {
    rmSync(launcher);
    // Return fake release assets whose GPG signature is invalid so ytdlp-unverified must trigger.
    const { privateKey } = await openpgp.generateKey({
      type: "rsa",
      rsaBits: 2048,
      userIDs: [{ name: "Untrusted", email: "untrusted@example.com" }],
    });
    const sig = await openpgp.sign({
      message: await openpgp.createMessage({ binary: new TextEncoder().encode("deadbeef  yt-dlp_macos\n") }),
      signingKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }),
      detached: true,
      format: "binary",
    });

    const confirm = vi.fn(async () => true);
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("api.github.com")) {
        return Response.json({
          tag_name: "2026.12.14",
          assets: [
            { name: "SHA2-256SUMS", browser_download_url: "https://example.com/SHA2-256SUMS" },
            { name: "SHA2-256SUMS.sig", browser_download_url: "https://example.com/SHA2-256SUMS.sig" },
            { name: "yt-dlp_macos", browser_download_url: "https://example.com/yt-dlp_macos" },
            { name: "yt-dlp.exe", browser_download_url: "https://example.com/yt-dlp.exe" },
            { name: "yt-dlp_arm64.exe", browser_download_url: "https://example.com/yt-dlp_arm64.exe" },
            { name: "yt-dlp_linux", browser_download_url: "https://example.com/yt-dlp_linux" },
            { name: "yt-dlp_linux_aarch64", browser_download_url: "https://example.com/yt-dlp_linux_aarch64" },
          ],
        });
      }
      if (url.endsWith(".sig")) return new Response(new Uint8Array(sig as Uint8Array));
      if (url.endsWith("SHA2-256SUMS")) return new Response("deadbeef  yt-dlp_macos\n");
      return new Response(new Uint8Array([1, 2, 3]));
    }) as typeof fetch;

    const { client, close } = await createHarness({ confirm, fetchImpl });
    try {
      const res = await client.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/post" },
      });
      expect(res.isError).toBe(true);
      expect(JSON.stringify(res.content)).toContain("verified");
      expect(confirm).toHaveBeenCalledTimes(1);
    } finally {
      await close();
    }
  });

  it("mendukung carousel, thumbnail, progres, validasi slot video, dan pemilihan potongan 15 detik / frame D23 dengan pembersihan file sementara", async () => {
    process.env.FAKE_JSON = [
      JSON.stringify({ id: "img-1", playlist_index: 1, thumbnail: "https://example.com/1.jpg" }),
      JSON.stringify({ id: "vid-long", playlist_index: 2, formats: [{ vcodec: "avc1" }], duration: 18, thumbnail: "https://example.com/2.jpg" }),
    ].join("\n");

    const selectCalls: Array<{ kind: string; seconds: number; source: string; output: string }> = [];
    const selectMedia: McpImportServices["selectMedia"] = async (input) => {
      selectCalls.push({ kind: input.kind, seconds: input.seconds, source: input.source, output: input.output });
      await writeFile(input.output, input.kind === "frame" ? jpeg : shortMp4);
    };

    const { client, close } = await createHarness({ selectMedia });
    try {
      const start = await client.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/carousel?fbclid=xyz" },
      });
      const { sessionId, items } = start.structuredContent as { sessionId: string; items: Array<{ index: number; kind: string }> };
      expect(items).toHaveLength(2);

      const thumb = await client.callTool({
        name: "get_url_import_thumbnail",
        arguments: { sessionId, index: 1 },
      });
      expect(thumb.isError).toBeFalsy();
      expect((thumb.content as Array<{ type: string }>)[0]?.type).toBe("image");

      const wrongKind = await client.callTool({
        name: "download_url_import_item",
        arguments: { sessionId, index: 1, targetKind: "video" },
      });
      expect(wrongKind.isError).toBe(true);
      expect(JSON.stringify(wrongKind.content)).toContain("not a video");

      const downloaded = await client.callTool({
        name: "download_url_import_item",
        arguments: { sessionId, index: 2, targetKind: "video" },
      });
      expect(downloaded.isError).toBeFalsy();
      expect(downloaded.structuredContent).toMatchObject({
        kind: "video",
        needsClipForVideoSlot: true,
      });

      const progress = await client.callTool({
        name: "get_url_import_progress",
        arguments: { sessionId },
      });
      expect(progress.structuredContent).toEqual({ percent: 75, downloading: false });

      // Attempting finish without selection on >15s video must fail and keep session alive.
      const unclipped = await client.callTool({
        name: "finish_url_import",
        arguments: { sessionId, index: 2 },
      });
      expect(unclipped.isError).toBe(true);
      expect(JSON.stringify(unclipped.content)).toContain("15 seconds");

      // Out-of-bounds startSeconds for 18s video (> 18 - 15 = 3s) must fail cleanly.
      const badBounds = await client.callTool({
        name: "finish_url_import",
        arguments: { sessionId, index: 2, selection: { kind: "clip", seconds: 5 } },
      });
      expect(badBounds.isError).toBe(true);
      expect(JSON.stringify(badBounds.content)).toContain("15 seconds");

      // Valid explicit selection completes import and stores origin.startSeconds.
      const clipped = await client.callTool({
        name: "finish_url_import",
        arguments: { sessionId, index: 2, selection: { kind: "clip", seconds: 2.5 } },
      });
      expect(clipped.isError).toBeFalsy();
      expect(clipped.structuredContent).toMatchObject({
        kind: "video",
        name: "example.com-vid-long-potongan.mp4",
        origin: { kind: "url", url: "https://example.com/carousel", startSeconds: 2.5 },
      });
      expect(selectCalls).toHaveLength(1);
      expect(selectCalls[0]?.seconds).toBe(2.5);
      expect(existsSync(join(dir, "tmp", "import", sessionId))).toBe(false);
    } finally {
      await close();
    }
  });

  it("membatalkan pemilihan media yang sedang berjalan dan membersihkan folder sementara", async () => {
    const selecting = Promise.withResolvers<void>();
    const { client, close } = await createHarness({
      selectMedia: (input) =>
        new Promise<void>((_resolve, reject) => {
          input.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          selecting.resolve();
        }),
    });
    try {
      process.env.FAKE_JSON = [
        JSON.stringify({ id: "img-1", playlist_index: 1, thumbnail: "https://example.com/1.jpg" }),
        JSON.stringify({ id: "vid-long", playlist_index: 2, formats: [{ vcodec: "avc1" }], duration: 18 }),
      ].join("\n");
      const start = await client.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/video" },
      });
      const { sessionId } = start.structuredContent as { sessionId: string };
      const downloaded = await client.callTool({ name: "download_url_import_item", arguments: { sessionId, index: 2 } });
      expect(downloaded.isError).toBeFalsy();

      const pendingFinish = client.callTool({
        name: "finish_url_import",
        arguments: { sessionId, index: 2, selection: { kind: "frame", seconds: 1.5 } },
      });
      await Promise.race([selecting.promise, pendingFinish.then(() => {
        throw new Error("Pemilihan media selesai sebelum pembatalan.");
      })]);
      const cancelled = await client.callTool({ name: "cancel_url_import", arguments: { sessionId } });
      expect(cancelled.structuredContent).toEqual({ sessionId, cancelled: true });

      const finishRes = await pendingFinish;
      expect(finishRes.isError).toBe(true);
      expect(existsSync(join(dir, "tmp", "import", sessionId))).toBe(false);
    } finally {
      await close();
    }
  });

  it("memeriksa dan memilih frame atau potongan video lokal sesuai D23 serta membersihkan file sementara", async () => {
    const localVideo = join(dir, "local-dance.mp4");
    writeFileSync(localVideo, longMp4);

    const { client, selectMedia, close } = await createHarness();
    try {
      const inspected = await client.callTool({
        name: "inspect_local_video",
        arguments: { filePath: localVideo },
      });
      expect(inspected.isError).toBeFalsy();
      expect(inspected.structuredContent).toMatchObject({
        kind: "video",
        mimeType: "video/mp4",
        exceedsClipLimit: true,
      });

      const frameResult = await client.callTool({
        name: "select_local_video",
        arguments: { filePath: localVideo, kind: "frame", seconds: 3.2 },
      });
      expect(frameResult.isError).toBeFalsy();
      expect(frameResult.structuredContent).toMatchObject({
        kind: "image",
        name: "local-dance-frame.jpg",
      });
      expect((frameResult.structuredContent as { origin?: unknown }).origin).toBeUndefined();

      const clipResult = await client.callTool({
        name: "select_local_video",
        arguments: { filePath: localVideo, kind: "clip", seconds: 1.5 },
      });
      expect(clipResult.isError).toBeFalsy();
      expect(clipResult.structuredContent).toMatchObject({
        kind: "video",
        name: "local-dance-potongan.mp4",
      });
      expect(selectMedia).toHaveBeenCalledTimes(2);
      expect(readdirSync(join(dir, "tmp", "import"))).toEqual([]);
    } finally {
      await close();
    }
  });

  it("menolak seluruh operasi impor URL saat mode hosted aktif", async () => {
    process.env.PROMPT_STUDIO_HOSTED = "1";
    const { client, close } = await createHarness();
    try {
      const res = await client.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/post" },
      });
      expect(res.isError).toBe(true);
      expect(JSON.stringify(res.content)).toContain("hosted");
    } finally {
      await close();
    }
  });

  it("melokalisasi pesan error media app untuk impor URL dan video lokal MCP sesuai bahasa aktif tanpa mengubah error validasi skema", async () => {
    const { client, close } = await createHarness();
    try {
      const nonVideoFile = join(dir, "notes.txt");
      writeFileSync(nonVideoFile, "not a media file");

      // Default English ('en'): unsupported format MediaError + app-authored non-video error
      const enUnsupported = await client.callTool({
        name: "inspect_local_video",
        arguments: { filePath: nonVideoFile },
      });
      expect(enUnsupported.isError).toBe(true);
      expect(JSON.stringify(enUnsupported.content)).toContain("This media format is unsupported.");

      const imageFile = join(dir, "photo.jpg");
      writeFileSync(imageFile, jpeg);
      const enNotVideo = await client.callTool({
        name: "select_local_video",
        arguments: { filePath: imageFile, kind: "frame", seconds: 0 },
      });
      expect(enNotVideo.isError).toBe(true);
      expect(JSON.stringify(enNotVideo.content)).toContain("Choose an MP4 or MOV video file.");

      const enBadUrl = await client.callTool({
        name: "start_url_import",
        arguments: { url: "ftp://example.com/file" },
      });
      expect(enBadUrl.isError).toBe(true);
      expect(JSON.stringify(enBadUrl.content)).toContain("Enter a valid HTTP or HTTPS URL.");

      // Switch to Indonesian ('id')
      db.setAppLocale("id");
      const idUnsupported = await client.callTool({
        name: "inspect_local_video",
        arguments: { filePath: nonVideoFile },
      });
      expect(idUnsupported.isError).toBe(true);
      expect(JSON.stringify(idUnsupported.content)).toContain("Format media tidak didukung.");

      const idNotVideo = await client.callTool({
        name: "select_local_video",
        arguments: { filePath: imageFile, kind: "frame", seconds: 0 },
      });
      expect(idNotVideo.isError).toBe(true);
      expect(JSON.stringify(idNotVideo.content)).toContain("File harus berupa video MP4 atau MOV.");

      // Unrelated MCP schema validation error stays untouched
      const badUuid = await client.callTool({
        name: "cancel_url_import",
        arguments: { sessionId: "not-a-uuid" },
      });
      expect(badUuid.isError).toBe(true);
      expect(JSON.stringify(badUuid.content)).toContain("UUID");
    } finally {
      await close();
    }
  });

  it("melokalisasi guard path lokal, error kode filesystem, fallback, dan menolak FIFO/perangkat khusus tanpa membukanya di kedua bahasa", async () => {
    const { client, selectMedia, close } = await createHarness();
    try {
      const missingPath = join(dir, "missing.mp4");
      const subDir = join(dir, "folder");
      mkdirSync(subDir);

      // Default EN
      const enMissing = await client.callTool({ name: "inspect_local_video", arguments: { filePath: missingPath } });
      expect(enMissing.isError).toBe(true);
      expect(enMissing.content).toEqual([{ type: "text", text: "File not found." }]);

      const enDir = await client.callTool({ name: "select_local_video", arguments: { filePath: subDir, kind: "frame", seconds: 0 } });
      expect(enDir.isError).toBe(true);
      expect(enDir.content).toEqual([{ type: "text", text: "The path points to a folder instead of a file." }]);

      if (process.platform !== "win32") {
        // Windows UNC path passed through schema is rejected cleanly in EN then ID
        const enUnc = await client.callTool({ name: "inspect_local_video", arguments: { filePath: "\\\\server\\share\\clip.mp4" } });
        expect(enUnc.isError).toBe(true);
        expect(enUnc.content).toEqual([{ type: "text", text: "Use an absolute path to a file on this computer." }]);

        // Special non-directory non-regular file (FIFO) must never be opened/read and must get truthful 'not a regular file'
        const fifoPath = join(dir, "pipe.mp4");
        execFileSync("mkfifo", [fifoPath]);
        const enFifoInspect = await client.callTool({ name: "inspect_local_video", arguments: { filePath: fifoPath } });
        expect(enFifoInspect.isError).toBe(true);
        expect(enFifoInspect.content).toEqual([{ type: "text", text: "The path is not a regular file." }]);

        const enFifoSelect = await client.callTool({ name: "select_local_video", arguments: { filePath: fifoPath, kind: "frame", seconds: 0 } });
        expect(enFifoSelect.isError).toBe(true);
        expect(enFifoSelect.content).toEqual([{ type: "text", text: "The path is not a regular file." }]);
        expect(selectMedia).not.toHaveBeenCalled();

        db.setAppLocale("id");
        const idUnc = await client.callTool({ name: "select_local_video", arguments: { filePath: "\\\\server\\share\\clip.mp4", kind: "frame", seconds: 0 } });
        expect(idUnc.isError).toBe(true);
        expect(idUnc.content).toEqual([{ type: "text", text: "Gunakan path absolut ke file di komputer ini." }]);

        const idFifo = await client.callTool({ name: "inspect_local_video", arguments: { filePath: fifoPath } });
        expect(idFifo.isError).toBe(true);
        expect(idFifo.content).toEqual([{ type: "text", text: "Path bukan merupakan file biasa." }]);
      }

      db.setAppLocale("id");
      const idMissing = await client.callTool({ name: "inspect_local_video", arguments: { filePath: missingPath } });
      expect(idMissing.isError).toBe(true);
      expect(idMissing.content).toEqual([{ type: "text", text: "File tidak ditemukan." }]);

      const idDir = await client.callTool({ name: "select_local_video", arguments: { filePath: subDir, kind: "frame", seconds: 0 } });
      expect(idDir.isError).toBe(true);
      expect(idDir.content).toEqual([{ type: "text", text: "Path menunjuk ke folder, bukan file." }]);
    } finally {
      await close();
    }

    // Also verify fallback messages & credential redaction in both locales via custom call stub
    let activeLocale: "en" | "id" = "en";
    const failingServer = new McpServer({ name: "import-fallback-test", version: "0.1.0" });
    registerImportTools(
      failingServer,
      async (path) => {
        if (path === "/import/progress") throw new Error("Failed with sk-secret1234567890");
        throw "non-error-value";
      },
      { getLocale: async () => activeLocale },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client2 = new Client({ name: "test-client-2", version: "1.0.0" });
    await Promise.all([failingServer.connect(serverTransport), client2.connect(clientTransport)]);
    try {
      const redacted = await client2.callTool({
        name: "get_url_import_progress",
        arguments: { sessionId: "11111111-1111-4111-8111-111111111111" },
      });
      expect(redacted.isError).toBe(true);
      expect(redacted.content).toEqual([{ type: "text", text: "Failed with [REDACTED]" }]);

      const enFallback = await client2.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/post" },
      });
      expect(enFallback.isError).toBe(true);
      expect(enFallback.content).toEqual([{ type: "text", text: "Could not start the URL import session." }]);

      activeLocale = "id";
      const idFallback = await client2.callTool({
        name: "start_url_import",
        arguments: { url: "https://example.com/post" },
      });
      expect(idFallback.isError).toBe(true);
      expect(idFallback.content).toEqual([{ type: "text", text: "Sesi impor URL gagal dimulai." }]);
    } finally {
      await Promise.all([client2.close(), failingServer.close()]);
    }
  });
});
