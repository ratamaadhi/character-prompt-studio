import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import type { DesktopInfo, UpdateState } from "./ipc.ts";
import {
  createDesktopBridgeHandler,
  registerDesktopTools,
  type DesktopBridgeDeps,
  type DesktopBridgeOperation,
  type DesktopBridgeServices,
  type DesktopUpdaterLike,
} from "./mcp-desktop-tools.ts";
import { UpdaterController } from "./updater/controller.ts";

function makeDesktopInfo(overrides: Partial<DesktopInfo> = {}): DesktopInfo {
  return {
    electron: "45.6.1",
    chromium: "136.0.0.0",
    node: "24.0.0",
    platform: "darwin",
    arch: "arm64",
    packaged: true,
    dataDir: "/Users/tama/.prompt-studio",
    logDir: "/Users/tama/.prompt-studio/logs",
    ffmpegDir: "/Applications/Character Prompt Studio.app/Contents/Resources/ffmpeg",
    ...overrides,
  };
}

function makeUpdateState(overrides: Partial<UpdateState> = {}): UpdateState {
  return {
    current: "0.4.0",
    allowPrerelease: true,
    status: { state: "idle", lastChecked: "2026-12-14T00:00:00.000Z" },
    ...overrides,
  };
}

async function createToolHarness(
  handler?: DesktopBridgeServices,
) {
  const calls: Array<{ operation: DesktopBridgeOperation; data: Record<string, unknown>; signal?: AbortSignal }> = [];
  const services: DesktopBridgeServices =
    handler ??
    vi.fn(async (operation, data, signal) => {
      calls.push({ operation, data, signal });
      switch (operation) {
        case "get_desktop_info":
          return makeDesktopInfo();
        case "open_media":
          return { opened: true, uploadId: String(data.uploadId ?? "") };
        case "open_log_folder":
          return { opened: true };
        case "get_update_status":
        case "check_for_updates":
          return makeUpdateState();
        case "install_update":
          return { started: true, version: "0.5.0", status: { state: "ready", version: "0.5.0", notesUrl: "https://github.com/ratamaadhi/character-prompt-studio/releases/tag/v0.5.0" } };
        case "set_update_prerelease":
          return makeUpdateState({ allowPrerelease: Boolean(data.allowPrerelease) });
      }
    });

  const server = new McpServer({ name: "prompt-studio-desktop-test", version: "0.4.0" });
  registerDesktopTools(server, services);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    calls,
    services,
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

function createMockBridgeDeps(overrides: Partial<DesktopBridgeDeps> = {}) {
  let state = makeUpdateState();
  const updater: DesktopUpdaterLike = {
    state: vi.fn(() => state),
    check: vi.fn(async () => state),
    install: vi.fn(async () => true),
    setAllowPrerelease: vi.fn((value: boolean) => {
      state = { ...state, allowPrerelease: value };
      return state;
    }),
  };
  const deps: DesktopBridgeDeps = {
    getInfo: vi.fn(async () => makeDesktopInfo()),
    openMedia: vi.fn(async () => true),
    openLogFolder: vi.fn(async () => true),
    updater,
    authorize: vi.fn(async () => true),
    ...overrides,
  };
  return {
    deps,
    updater,
    setState(next: UpdateState) {
      state = next;
    },
  };
}

describe("registerDesktopTools", () => {
  it("mendaftarkan seluruh tool desktop tahap 4 dengan deskripsi bahasa Indonesia dan metadata keamanan", async () => {
    const { client, close } = await createToolHarness();
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "get_desktop_info",
        "open_media",
        "open_log_folder",
        "get_update_status",
        "check_for_updates",
        "install_update",
        "set_update_prerelease",
      ]);

      for (const tool of tools) {
        expect(tool.description).toBeTruthy();
        expect(tool.outputSchema).toBeDefined();
      }

      expect(tools.find((t) => t.name === "get_desktop_info")?.annotations?.readOnlyHint).toBe(true);
      expect(tools.find((t) => t.name === "get_update_status")?.annotations?.readOnlyHint).toBe(true);
      expect(tools.find((t) => t.name === "check_for_updates")?.annotations?.openWorldHint).toBe(true);
      expect(tools.find((t) => t.name === "install_update")?.annotations?.idempotentHint).toBe(false);
    } finally {
      await close();
    }
  });

  it("menolak argumen berbahaya: secret pemanggil, target shell bebas, dan path umum selain uploadId valid", async () => {
    const { client, services, close } = await createToolHarness();
    try {
      const invalidMediaIds = [
        "",
        "   ",
        "../secret.png",
        "a..b",
        "/Users/tama/photo.png",
        "C:\\temp\\photo.png",
        "file:///etc/passwd",
        "https://evil.test/a.png",
        ".hidden",
        "id with space",
        "id;rm -rf",
      ];
      for (const uploadId of invalidMediaIds) {
        const res = await client.callTool({ name: "open_media", arguments: { uploadId } });
        expect(res.isError).toBe(true);
      }

      const extraOnMedia = await client.callTool({
        name: "open_media",
        arguments: { uploadId: "up-1", path: "/etc/passwd" },
      });
      expect(extraOnMedia.isError).toBe(true);

      const extraOnLog = await client.callTool({
        name: "open_log_folder",
        arguments: { target: "/tmp", shell: "open" },
      });
      expect(extraOnLog.isError).toBe(true);

      const extraOnInfo = await client.callTool({
        name: "get_desktop_info",
        arguments: { includeLogs: true, apiKey: "sk-1234567890" },
      });
      expect(extraOnInfo.isError).toBe(true);

      const extraOnInstall = await client.callTool({
        name: "install_update",
        arguments: { version: "0.5.0", approved: true, token: "secret" },
      });
      expect(extraOnInstall.isError).toBe(true);

      const badVersionOnInstall = await client.callTool({
        name: "install_update",
        arguments: { version: "../0.5.0" },
      });
      expect(badVersionOnInstall.isError).toBe(true);

      const extraOnPrerelease = await client.callTool({
        name: "set_update_prerelease",
        arguments: { allowPrerelease: true, secret: "sk-secret123456" },
      });
      expect(extraOnPrerelease.isError).toBe(true);

      expect(services).not.toHaveBeenCalled();

      const validMedia = await client.callTool({
        name: "open_media",
        arguments: { uploadId: "  550e8400-e29b-41d4-a716-446655440000  " },
      });
      expect(validMedia.isError).toBeFalsy();
      expect(validMedia.structuredContent).toEqual({
        opened: true,
        uploadId: "550e8400-e29b-41d4-a716-446655440000",
      });
      expect(services).toHaveBeenCalledWith(
        "open_media",
        { uploadId: "550e8400-e29b-41d4-a716-446655440000" },
        expect.any(AbortSignal),
      );
    } finally {
      await close();
    }
  });

  it("memastikan output read-only dan error bebas isi log, path internal bocor, dan kredensial", async () => {
    const leakyService: DesktopBridgeServices = async (operation) => {
      if (operation === "get_desktop_info") {
        return {
          ...makeDesktopInfo({
            electron: "45.6.1 Bearer secret-token-123",
          }),
          logContents: "2026-12-14 INFO secret log line",
          logs: ["line 1"],
          apiKey: "sk-live-1234567890",
          credential: "top-secret",
        };
      }
      if (operation === "get_update_status") {
        return {
          current: "0.4.0",
          allowPrerelease: true,
          status: {
            state: "error",
            message: "Gagal akses /Users/tama/.prompt-studio/token dengan key sk-secret-abcdef123456",
            lastChecked: null,
          },
          logContents: "should-be-stripped",
          token: "bearer-secret",
        };
      }
      if (operation === "open_log_folder") {
        return {
          opened: true,
          logContents: "raw log file contents",
          apiKey: "sk-1234567890",
        };
      }
      if (operation === "open_media") {
        throw new Error("Gagal membuka /Users/tama/.prompt-studio/media/up-1/original.png?token=abc");
      }
      throw Object.assign(new Error("missing"), { code: "ENOENT" });
    };

    const { client, close } = await createToolHarness(leakyService);
    try {
      const info = await client.callTool({ name: "get_desktop_info", arguments: {} });
      expect(info.isError).toBeFalsy();
      const infoText = JSON.stringify(info);
      expect(infoText).not.toContain("logContents");
      expect(infoText).not.toContain("secret log line");
      expect(infoText).not.toContain("sk-live-1234567890");
      expect(infoText).not.toContain("top-secret");
      expect(infoText).not.toContain("secret-token-123");
      expect((info.structuredContent as DesktopInfo).electron).toBe("45.6.1 Bearer [REDACTED]");

      const status = await client.callTool({ name: "get_update_status", arguments: {} });
      expect(status.isError).toBeFalsy();
      const statusText = JSON.stringify(status);
      expect(statusText).not.toContain("should-be-stripped");
      expect(statusText).not.toContain("bearer-secret");
      expect(statusText).not.toContain("sk-secret-abcdef123456");
      expect(statusText).not.toContain("/Users/tama/.prompt-studio");
      expect(status.structuredContent).toEqual({
        current: "0.4.0",
        allowPrerelease: true,
        status: {
          state: "error",
          message: "Gagal akses [PATH] dengan key [REDACTED]",
          lastChecked: null,
        },
      });

      const logFolder = await client.callTool({ name: "open_log_folder", arguments: {} });
      expect(logFolder.isError).toBeFalsy();
      expect(logFolder.structuredContent).toEqual({ opened: true });
      expect(JSON.stringify(logFolder)).not.toContain("raw log file contents");
      expect(JSON.stringify(logFolder)).not.toContain("sk-1234567890");

      const mediaErr = await client.callTool({ name: "open_media", arguments: { uploadId: "up-1" } });
      expect(mediaErr.isError).toBe(true);
      expect(JSON.stringify(mediaErr.content)).not.toContain("/Users/tama");
      expect(JSON.stringify(mediaErr.content)).toContain("[PATH]");

      const enoentErr = await client.callTool({ name: "check_for_updates", arguments: {} });
      expect(enoentErr.isError).toBe(true);
      expect(enoentErr.content).toEqual([{ type: "text", text: "File atau folder tidak ditemukan." }]);
    } finally {
      await close();
    }
  });
});

describe("createDesktopBridgeHandler", () => {
  it("mengotorisasi install_update di proses utama, mengikat versi/state siap pasang, dan mendukung koordinasi drain", async () => {
    const readyState = makeUpdateState({
      status: {
        state: "ready",
        version: "0.5.0",
        notesUrl: "https://github.com/ratamaadhi/character-prompt-studio/releases/tag/v0.5.0",
      },
    });
    const { deps, updater, setState } = createMockBridgeDeps();
    setState(readyState);
    const handler = createDesktopBridgeHandler(deps);
    const { client, close } = await createToolHarness(handler);

    try {
      // Mismatch expected version is rejected before authorization.
      const mismatch = await client.callTool({
        name: "install_update",
        arguments: { version: "0.9.0" },
      });
      expect(mismatch.isError).toBe(true);
      expect(deps.authorize).not.toHaveBeenCalled();
      expect(updater.install).not.toHaveBeenCalled();

      // Happy path with bound version & authorization.
      const ok = await client.callTool({
        name: "install_update",
        arguments: { version: "0.5.0" },
      });
      expect(ok.isError).toBeFalsy();
      expect(deps.authorize).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: "install_update",
          target: {
            operation: "install_update",
            version: "0.5.0",
            current: "0.4.0",
            notesUrl: "https://github.com/ratamaadhi/character-prompt-studio/releases/tag/v0.5.0",
          },
        }),
        expect.any(AbortSignal),
      );
      expect(updater.install).toHaveBeenCalledTimes(1);
      expect(ok.structuredContent).toMatchObject({ started: true, version: "0.5.0" });
    } finally {
      await close();
    }
  });

  it("menolak install_update jika belum ready, konfirmasi ditolak, atau versi/state berubah selama otorisasi", async () => {
    const { deps, updater, setState } = createMockBridgeDeps();
    const handler = createDesktopBridgeHandler(deps);

    // Not ready (idle)
    await expect(handler("install_update", {})).rejects.toThrow(/Belum ada pembaruan siap pasang/);
    expect(deps.authorize).not.toHaveBeenCalled();

    // Ready but user declines
    setState(
      makeUpdateState({
        status: { state: "ready", version: "0.5.0", notesUrl: "https://example.test/0.5.0" },
      }),
    );
    vi.mocked(deps.authorize).mockResolvedValueOnce(false);
    await expect(handler("install_update", {})).rejects.toThrow(/tidak disetujui/);
    expect(updater.install).not.toHaveBeenCalled();

    // TOCTOU: version changes while confirmation dialog is open
    vi.mocked(deps.authorize).mockImplementationOnce(async () => {
      setState(
        makeUpdateState({
          status: { state: "ready", version: "0.6.0", notesUrl: "https://example.test/0.6.0" },
        }),
      );
      return true;
    });
    await expect(handler("install_update", { version: "0.5.0" })).rejects.toThrow(/berubah selama konfirmasi/);
    expect(updater.install).not.toHaveBeenCalled();
  });

  it("mengoordinasikan drain dan instalasi melalui scheduleInstall di luar request worker aktif", async () => {
    const { deps, updater, setState } = createMockBridgeDeps({
      scheduleInstall: vi.fn((runInstall) => {
        scheduled = runInstall;
        return true;
      }),
    });
    let scheduled: (() => Promise<boolean>) | undefined;
    setState(
      makeUpdateState({
        status: { state: "ready", version: "0.5.0", notesUrl: "https://example.test/0.5.0" },
      }),
    );
    const handler = createDesktopBridgeHandler(deps);

    const res = await handler("install_update", {});
    expect(res).toMatchObject({ started: true, version: "0.5.0" });
    // Install has not executed inline during the request.
    expect(updater.install).not.toHaveBeenCalled();
    expect(scheduled).toBeDefined();

    // If state changed before scheduled drain runs, install is skipped safely.
    setState(
      makeUpdateState({
        status: { state: "ready", version: "0.5.1", notesUrl: "https://example.test/0.5.1" },
      }),
    );
    expect(await scheduled!()).toBe(false);
    expect(updater.install).not.toHaveBeenCalled();

    // Restore matching prepared version and execute scheduled install.
    setState(
      makeUpdateState({
        status: { state: "ready", version: "0.5.0", notesUrl: "https://example.test/0.5.0" },
      }),
    );
    expect(await scheduled!()).toBe(true);
    expect(updater.install).toHaveBeenCalledTimes(1);
  });

  it("mengotorisasi set_update_prerelease di proses utama dan mengikat ke state/versi saat konfirmasi", async () => {
    const { deps, updater, setState } = createMockBridgeDeps();
    setState(
      makeUpdateState({
        allowPrerelease: true,
        status: { state: "ready", version: "0.5.0-rc.1", notesUrl: "https://example.test/rc1" },
      }),
    );
    const handler = createDesktopBridgeHandler(deps);

    // Approved while state matches
    const updated = await handler("set_update_prerelease", { allowPrerelease: false });
    expect(deps.authorize).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "set_update_prerelease",
        target: {
          operation: "set_update_prerelease",
          allowPrerelease: false,
          previousAllowPrerelease: true,
          current: "0.4.0",
          statusState: "ready",
          preparedVersion: "0.5.0-rc.1",
        },
      }),
      undefined,
    );
    expect(updater.setAllowPrerelease).toHaveBeenCalledWith(false);
    expect(updated).toMatchObject({ allowPrerelease: false });

    // Declined
    vi.mocked(deps.authorize).mockResolvedValueOnce(false);
    await expect(handler("set_update_prerelease", { allowPrerelease: true })).rejects.toThrow(/tidak disetujui/);
    expect(updater.setAllowPrerelease).toHaveBeenCalledTimes(1);

    // State changed mid-dialog
    vi.mocked(deps.authorize).mockImplementationOnce(async () => {
      setState(makeUpdateState({ allowPrerelease: false, status: { state: "idle", lastChecked: null } }));
      return true;
    });
    await expect(handler("set_update_prerelease", { allowPrerelease: true })).rejects.toThrow(/berubah selama konfirmasi/);
    expect(updater.setAllowPrerelease).toHaveBeenCalledTimes(1);

    // Unsupported mode rejected before authorize
    setState(
      makeUpdateState({
        status: { state: "unsupported", reason: "Pembaruan otomatis hanya tersedia di app yang terpasang." },
      }),
    );
    vi.mocked(deps.authorize).mockClear();
    await expect(handler("set_update_prerelease", { allowPrerelease: true })).rejects.toThrow(/hanya tersedia/);
    expect(deps.authorize).not.toHaveBeenCalled();
  });

  it("bekerja langsung bersama UpdaterController nyata tanpa menjalankan instalasi sungguhan", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cps-mcp-desktop-test-"));
    try {
      const controller = new UpdaterController({
        current: "0.4.0",
        platform: "darwin",
        arch: "arm64",
        exePath: "/Applications/Character Prompt Studio.app/Contents/MacOS/Character Prompt Studio",
        env: {},
        dataDir: dir,
        pid: process.pid,
        packaged: true,
        fetch: async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } }),
        run: async () => ({ stdout: "" }),
        isWritable: () => true,
        log: { info: () => undefined, warn: () => undefined, error: () => undefined },
        native: async () => ({ download: async () => "", install: () => undefined }),
        quit: () => undefined,
      });

      const authorize = vi.fn(async () => true);
      const handler = createDesktopBridgeHandler({
        getInfo: () => makeDesktopInfo({ dataDir: dir, logDir: join(dir, "logs") }),
        openMedia: async () => true,
        openLogFolder: async () => true,
        updater: controller,
        authorize,
      });

      const { client, close } = await createToolHarness(handler);
      try {
        const checked = await client.callTool({ name: "check_for_updates", arguments: {} });
        expect(checked.isError).toBeFalsy();
        expect(checked.structuredContent).toMatchObject({
          current: "0.4.0",
          allowPrerelease: true,
          status: { state: "idle" },
        });

        const updated = await client.callTool({
          name: "set_update_prerelease",
          arguments: { allowPrerelease: false },
        });
        expect(updated.isError).toBeFalsy();
        expect(updated.structuredContent).toMatchObject({
          current: "0.4.0",
          allowPrerelease: false,
          status: { state: "idle" },
        });
        expect(authorize).toHaveBeenCalledTimes(1);

        const installWhenIdle = await client.callTool({
          name: "install_update",
          arguments: {},
        });
        expect(installWhenIdle.isError).toBe(true);
        expect(JSON.stringify(installWhenIdle.content)).toContain("Belum ada pembaruan siap pasang");
      } finally {
        controller.stop();
        await close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("melokalkan prompt konfirmasi lokal sesuai bahasa aktif (default en, atau id)", async () => {
    let locale: "en" | "id" = "en";
    const { deps, setState } = createMockBridgeDeps({ getLocale: () => locale });
    setState(
      makeUpdateState({
        status: {
          state: "ready",
          version: "0.5.0",
          notesUrl: "https://github.com/ratamaadhi/character-prompt-studio/releases/tag/v0.5.0",
        },
      }),
    );
    const handler = createDesktopBridgeHandler(deps);

    await handler("set_update_prerelease", { allowPrerelease: false });
    expect(deps.authorize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "Change Pre-release Update Channel",
        message: "Disable pre-release updates for Character Prompt Studio?",
        detail: "Current version: 0.4.0. Current status: ready.",
      }),
      undefined,
    );

    locale = "id";
    await handler("install_update", { version: "0.5.0" });
    expect(deps.authorize).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "Pasang Pembaruan Aplikasi",
        message: "Pasang Character Prompt Studio versi 0.5.0 sekarang?",
        detail: "Versi saat ini: 0.4.0. Aplikasi akan menghentikan backend lokal sementara lalu memulai ulang.",
      }),
      undefined,
    );
  });
});
