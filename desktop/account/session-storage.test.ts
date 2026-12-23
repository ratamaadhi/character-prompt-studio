import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fileStorage } from "./session-storage";

const safeStorage = vi.hoisted(() => ({
  isEncryptionAvailable: vi.fn(() => true),
  encryptString: vi.fn((value: string) => Buffer.from(`enc:${value}`)),
  decryptString: vi.fn((value: Buffer) => value.toString().slice(4)),
}));
vi.mock("electron", () => ({ default: { app: { userAgentFallback: "test" }, safeStorage, webContents: {} }, shell: {} }));

const dirs: string[] = [];
function sessionFile() {
  const dir = mkdtempSync(join(tmpdir(), "ps-session-"));
  dirs.push(dir);
  return join(dir, "account", "session.json");
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.clearAllMocks();
});

const COOKIE = "better-auth.cookie";
const setCookie = "better-auth.session_token=abc; Path=/; HttpOnly; Secure; SameSite=Lax";

// Drives the patched plugin the way a sign-in response does, then reads the cookie back.
async function signInThroughPlugin(file: string, plain: boolean) {
  const { electronClient } = await import("@better-auth/electron/client");
  const plugin = electronClient({ signInURL: "https://example.test/sign-in", protocol: { scheme: "com.example.app" }, storage: fileStorage(file, { plain }) });
  await plugin.fetchPlugins![0]!.hooks!.onSuccess!({
    response: new Response(null, { headers: { "set-cookie": setCookie } }),
    request: { url: new URL("https://example.test/api/auth/electron/token") },
    data: null,
  } as never);
  const actions = plugin.getActions!(vi.fn() as never, { notify: vi.fn(), atoms: {} } as never, {} as never);
  return actions.getCookie();
}

describe("fileStorage", () => {
  it("keeps plain session values out of safeStorage, in an owner-only file", async () => {
    const file = sessionFile();
    expect(await signInThroughPlugin(file, true)).toContain("better-auth.session_token=abc");
    expect(safeStorage.encryptString).not.toHaveBeenCalled();
    expect(safeStorage.decryptString).not.toHaveBeenCalled();
    expect(JSON.parse(readFileSync(file, "utf8"))[COOKIE].plain).toContain("abc");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("still encrypts with safeStorage when not plain", async () => {
    const file = sessionFile();
    expect(await signInThroughPlugin(file, false)).toContain("better-auth.session_token=abc");
    expect(safeStorage.encryptString).toHaveBeenCalled();
    expect(typeof JSON.parse(readFileSync(file, "utf8"))[COOKIE]).toBe("string");
  });

  it("reads a value an older build encrypted as missing, without decrypting it", () => {
    const file = sessionFile();
    fileStorage(file, { plain: false }).setItem(COOKIE, "ZW5jOnt9");
    expect(fileStorage(file, { plain: true }).getDecrypted!(COOKIE)).toBeNull();
    expect(safeStorage.decryptString).not.toHaveBeenCalled();
    writeFileSync(file, "not json");
    expect(fileStorage(file, { plain: true }).getDecrypted!(COOKIE)).toBeNull();
  });
});
