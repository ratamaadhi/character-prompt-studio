import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as openpgp from "openpgp";
import { assetName, verifyAsset, verifyChecksums } from "./ytdlp-binary.ts";

describe("yt-dlp signatures", () => {
  it("accepts a valid signed checksum and rejects tampering", async () => {
    const { privateKey, publicKey } = await openpgp.generateKey({ type: "rsa", rsaBits: 2048, userIDs: [{ name: "Test" }] });
    const key = await openpgp.readKey({ armoredKey: publicKey });
    const asset = new TextEncoder().encode("binary");
    const data = new TextEncoder().encode(`${createHash("sha256").update(asset).digest("hex")}  yt-dlp_linux\n`);
    const signature = await openpgp.sign({ message: await openpgp.createMessage({ binary: data }), signingKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }), detached: true, format: "binary" });
    await expect(verifyChecksums(data, signature, publicKey, key.getFingerprint())).resolves.toBeUndefined();
    await expect(verifyAsset(data, signature, asset, "yt-dlp_linux", publicKey, key.getFingerprint())).resolves.toBeUndefined();
    await expect(verifyAsset(data, signature, new Uint8Array([0]), "yt-dlp_linux", publicKey, key.getFingerprint())).rejects.toThrow();
    await expect(verifyAsset(data, signature, asset, "missing", publicKey, key.getFingerprint())).rejects.toThrow();
    const damaged = signature.slice(); damaged[damaged.length - 1]! ^= 1;
    await expect(verifyChecksums(data, damaged, publicKey, key.getFingerprint())).rejects.toThrow();
    await expect(verifyChecksums(new TextEncoder().encode("changed"), signature, publicKey, key.getFingerprint())).rejects.toThrow();
    await expect(verifyChecksums(data, signature, publicKey, "bad fingerprint")).rejects.toThrow();
  });
  it("selects supported assets", () => {
    expect(assetName("darwin", "arm64")).toBe("yt-dlp_macos");
    expect(assetName("win32", "arm64")).toBe("yt-dlp_arm64.exe");
    expect(assetName("linux", "arm64")).toBe("yt-dlp_linux_aarch64");
    expect(assetName("freebsd", "x64")).toBeUndefined();
  });
});

it("installs only a verified release and removes its temporary files on failure", async () => {
  const { mkdtemp, readFile, readdir, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { vi } = await import("vitest");
  const dir = await mkdtemp(join(tmpdir(), "ytdlp-install-test-"));
  try {
    const { privateKey, publicKey } = await openpgp.generateKey({ type: "rsa", rsaBits: 2048, userIDs: [{ name: "Fixture" }] });
    const fingerprint = (await openpgp.readKey({ armoredKey: publicKey })).getFingerprint();
    vi.resetModules();
    vi.doMock("./ytdlp-public-key.ts", () => ({ YTDLP_PUBLIC_KEY: publicKey, YTDLP_KEY_FINGERPRINT: fingerprint }));
    const { install, status, maybeUpdate, remove } = await import("./ytdlp-binary.ts");
    const asset = new TextEncoder().encode("binary");
    const sums = new TextEncoder().encode(`${createHash("sha256").update(asset).digest("hex")}  yt-dlp_linux\n`);
    const signature = await openpgp.sign({ message: await openpgp.createMessage({ binary: sums }), signingKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }), detached: true, format: "binary" });
    const release = { tag_name: "2026.12.12", assets: ["SHA2-256SUMS", "SHA2-256SUMS.sig", "yt-dlp_linux"].map((name) => ({ name, browser_download_url: `https://example.com/${name}` })) };
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("api.github.com")) return Response.json(release);
      const body = url.endsWith(".sig") ? signature : url.endsWith("SUMS") ? sums : asset;
      return new Response(body as Uint8Array<ArrayBuffer>);
    }) as unknown as typeof fetch;
    const opts = { dir, platform: "linux" as const, arch: "x64", fetch: fetcher, now: () => new Date("2026-12-13T00:00:00Z") };
    await install(opts);
    expect(await readFile(join(dir, "yt-dlp"))).toEqual(Buffer.from(asset));
    expect(await status(opts)).toMatchObject({ installed: true, version: "2026.12.12", system: false });
    const calls = vi.mocked(fetcher).mock.calls.length;
    await maybeUpdate(opts);
    expect(vi.mocked(fetcher).mock.calls.length).toBe(calls);
    await remove(opts);
    expect((await status(opts)).installed).toBe(false);
    release.assets = release.assets.filter((a) => a.name !== "yt-dlp_linux");
    await expect(install(opts)).rejects.toMatchObject({ kind: "ytdlp-unverified" });
    expect(await readdir(dir)).toEqual([]);
  } finally { vi.doUnmock("./ytdlp-public-key.ts"); vi.resetModules(); await rm(dir, { recursive: true, force: true }); }
});
