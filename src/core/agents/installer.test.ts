import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProcess } from "../runner/process.ts";
import { agentSupported, installAgent, installedAgent, latestAgentRelease, managedAgentPaths, removeAgent, type InstallerOptions, type InstallProgress } from "./installer.ts";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "agent-installer-test-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const digest = (algorithm: string, data: Uint8Array) => createHash(algorithm).update(data).digest("hex");

/** Serves one Codex release whose program is `program`. */
function codexServer(version: string, program: string, change: { digest?: string | null; body?: Uint8Array } = {}) {
  const packed = zstdCompressSync(Buffer.from(program));
  return vi.fn(async (input: string | URL | Request) => String(input).includes("api.github.com")
    ? Response.json({ tag_name: `rust-v${version}`, assets: [{ name: "codex-x86_64-unknown-linux-musl.zst", browser_download_url: "https://example.com/codex.zst", digest: change.digest === undefined ? `sha256:${digest("sha256", packed)}` : change.digest }] })
    : new Response((change.body ?? packed) as Uint8Array<ArrayBuffer>, { headers: { "content-length": String(packed.length) } })) as unknown as typeof fetch;
}
const options = (fetch: typeof globalThis.fetch, more: Partial<InstallerOptions> = {}): InstallerOptions => ({ dir, fetch, platform: "linux", arch: "x64", verifyProgram: async () => {}, ...more });

describe("installAgent", () => {
  it("installs a verified release, reports progress, and does not download the same version again", async () => {
    const fetch = codexServer("1.2.3", "program");
    const progress: InstallProgress[] = [];
    const installed = await installAgent("codex", options(fetch, { onProgress: (p) => progress.push(p) }));
    expect(installed).toEqual({ version: "1.2.3", path: join(dir, "codex", "1.2.3", "codex") });
    expect(await readFile(installed.path, "utf8")).toBe("program");
    expect(await installedAgent("codex", { dir, platform: "linux" })).toEqual(installed);
    expect(progress[0]).toMatchObject({ phase: "downloading", totalBytes: expect.any(Number) });
    expect(progress.at(-1)).toMatchObject({ phase: "checking", receivedBytes: progress[0]!.totalBytes });

    vi.mocked(fetch).mockClear();
    await installAgent("codex", options(fetch));
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toEqual([expect.stringContaining("api.github.com")]);
  });

  it("replaces the old version only after the new one passes its checks", async () => {
    await installAgent("codex", options(codexServer("1.0.0", "old")));
    const rejected = installAgent("codex", options(codexServer("2.0.0", "new"), { verifyProgram: async () => { throw new Error("leaks"); } }));
    await expect(rejected).rejects.toMatchObject({ kind: "incompatible" });
    expect((await installedAgent("codex", { dir, platform: "linux" }))?.version).toBe("1.0.0");
    expect((await readdir(join(dir, "codex"))).sort()).toEqual(["1.0.0", "active.json"]);

    await installAgent("codex", options(codexServer("2.0.0", "new")));
    expect((await readdir(join(dir, "codex"))).sort()).toEqual(["2.0.0", "active.json"]);
  });

  it("rejects a download that does not match its checksum before running it", async () => {
    const verifyProgram = vi.fn(async () => {});
    await expect(installAgent("codex", options(codexServer("1.0.0", "program", { body: zstdCompressSync(Buffer.from("tampered")) }), { verifyProgram }))).rejects.toMatchObject({ kind: "unverified" });
    expect(verifyProgram).not.toHaveBeenCalled();
    expect(await readdir(join(dir, "codex"))).toEqual([]);
  });

  it("says when GitHub limits the network instead of blaming the connection", async () => {
    const answer = (status: number) => vi.fn(async () => new Response("", { status })) as unknown as typeof globalThis.fetch;
    await expect(installAgent("codex", options(answer(403)))).rejects.toMatchObject({ kind: "rate-limited" });
    await expect(installAgent("codex", options(answer(500)))).rejects.toMatchObject({ kind: "download" });
  });

  it("stops when cancelled and leaves nothing behind", async () => {
    const controller = new AbortController();
    const cancelled = installAgent("codex", options(codexServer("1.0.0", "program"), { signal: controller.signal, onProgress: () => controller.abort(new Error("cancelled")) }));
    await expect(cancelled).rejects.toThrow("cancelled");
    expect(await readdir(join(dir, "codex"))).toEqual([]);
  });

  it("installs an unpacked Windows program", async () => {
    const program = Buffer.from("exe");
    const fetch = vi.fn(async (input: string | URL | Request) => String(input).endsWith("windows_amd64.json")
      ? Response.json({ version: "1.6.4", url: "https://example.com/cli.exe", sha512: digest("sha512", program) })
      : new Response(program)) as unknown as typeof globalThis.fetch;
    const installed = await installAgent("antigravity", options(fetch, { platform: "win32" }));
    expect(installed.path).toBe(join(dir, "antigravity", "1.6.4", "agy.exe"));
    expect(await readFile(installed.path, "utf8")).toBe("exe");
  });

  it.skipIf(process.platform === "win32")("unpacks a tarball that holds exactly one program", async () => {
    const pack = async (names: string[]) => {
      const source = await mkdtemp(join(dir, "source-"));
      await Promise.all(names.map((name) => writeFile(join(source, name), "program")));
      await runProcess({ command: "tar", args: ["-czf", join(dir, "a.tgz"), "-C", source, ...names], cwd: dir, signal: AbortSignal.timeout(10_000) });
      const body = await readFile(join(dir, "a.tgz"));
      return vi.fn(async (input: string | URL | Request) => String(input).endsWith(".json")
        ? Response.json({ version: "1.6.4", url: "https://example.com/cli.tar.gz", sha512: digest("sha512", body) })
        : new Response(body)) as unknown as typeof globalThis.fetch;
    };
    await expect(installAgent("antigravity", options(await pack(["antigravity", "extra"]), { platform: "darwin" }))).rejects.toMatchObject({ kind: "download" });
    const installed = await installAgent("antigravity", options(await pack(["antigravity"]), { platform: "darwin" }));
    expect(await readFile(installed.path, "utf8")).toBe("program");
  });
});

describe("latestAgentRelease", () => {
  it.each([
    ["a missing checksum", codexServer("1.0.0", "x", { digest: null })],
    ["a malformed checksum", codexServer("1.0.0", "x", { digest: "sha256:abc" })],
    ["a version that is not a folder name", codexServer("../../evil", "x")],
    ["an HTTP error", vi.fn(async () => new Response(null, { status: 403 })) as unknown as typeof fetch],
  ])("rejects %s", async (_name, fetch) => {
    await expect(latestAgentRelease("codex", options(fetch))).rejects.toMatchObject({ kind: "download" });
  });

  it("offers only devices that passed the spike", async () => {
    expect(agentSupported("antigravity", "darwin", "arm64")).toBe(true);
    expect(agentSupported("antigravity", "win32", "x64")).toBe(true);
    expect(agentSupported("antigravity", "linux", "x64")).toBe(false);
    expect(agentSupported("codex", "linux", "x64")).toBe(true);
    expect(agentSupported("codex", "linux", "ia32")).toBe(false);
    await expect(latestAgentRelease("antigravity", options(codexServer("1.0.0", "x")))).rejects.toMatchObject({ kind: "unsupported" });
  });
});

it("lists installed agents and ignores damaged records", async () => {
  expect(await managedAgentPaths(dir)).toEqual({});
  const name = `codex${process.platform === "win32" ? ".exe" : ""}`;
  await mkdir(join(dir, "codex", "1.0.0"), { recursive: true });
  await writeFile(join(dir, "codex", "1.0.0", name), "program", { mode: 0o755 });
  await writeFile(join(dir, "codex", "active.json"), '{"version":"1.0.0"}');
  await mkdir(join(dir, "antigravity"));
  await writeFile(join(dir, "antigravity", "active.json"), "{");
  expect(await managedAgentPaths(dir)).toEqual({ codex: join(dir, "codex", "1.0.0", name) });
  await removeAgent("codex", { dir });
  expect(await managedAgentPaths(dir)).toEqual({});
});
