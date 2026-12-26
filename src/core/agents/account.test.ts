import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountEnv, accountStatus, listAccountModels, loginAccount, logoutAccount, type AccountTarget, type ManagedAgentId } from "./account.ts";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "agent-account-test-")); });
afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }); });

async function target(id: ManagedAgentId, body: string): Promise<AccountTarget> {
  const command = join(dir, id);
  await writeFile(command, `#!${process.execPath}\nconst fs = require("fs"), path = require("path");\n${body}`);
  await chmod(command, 0o755);
  return { id, command, folder: join(dir, "account") };
}

const codex = (login: string) => target("codex", `
const token = path.join(process.env.CODEX_HOME, "auth.json"), command = process.argv.slice(2).join(" ");
if (command === "login status") console.error(fs.existsSync(token) ? "Logged in using ChatGPT" : "Not logged in");
else if (command === "logout") fs.rmSync(token, { force: true });
else { console.error("navigate to this URL:\\n\\nhttps://auth.openai.com/oauth/authorize?x=1\\n"); ${login} }`);

const agy = (authenticate: string, signedIn = "fs.existsSync(token)") => target("antigravity", `
const folder = process.argv[process.argv.indexOf("--gemini-dir") + 1];
const token = path.join(folder, "antigravity-cli", "antigravity-oauth-token");
const save = () => { fs.mkdirSync(path.dirname(token), { recursive: true }); fs.writeFileSync(token, "secret"); };
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  const answer = (value) => console.log(JSON.stringify({ jsonrpc: "2.0", id, ...value }));
  if (method === "authenticate") { ${authenticate} }
  else if (method === "logout") { fs.rmSync(token, { force: true }); answer({ result: {} }); }
  else if (method === "session/new" && !(${signedIn})) answer({ error: { code: -32000, message: "Authentication required" } });
  else answer({ result: method === "session/new" ? { models: { availableModels: [{ modelId: "gemini-a", name: "Gemini A" }] } } : {} });
});`);

// The programs are shebang scripts; installer.smoke.ts covers Windows with the real ones.
describe.skipIf(process.platform === "win32")("agent accounts", () => {
  it.each([
    ["codex", () => codex('fs.writeFileSync(token, "{}");')],
    ["antigravity", () => agy("save(); answer({ result: {} });")],
  ] as const)("signs in to %s and out again", async (_id, make) => {
    const account = await make();
    await loginAccount(account);
    expect(await accountStatus(account)).toBe("signed-in");
    await logoutAccount(account);
    expect(await accountStatus(account)).toBe("signed-out");
  });

  it("lists the models of an Antigravity account, and none when it is signed out", async () => {
    const account = await agy("save(); answer({ result: {} });");
    await loginAccount(account);
    expect(await listAccountModels(account)).toEqual([{ id: "gemini-a", label: "Gemini A" }]);
    await logoutAccount(account);
    expect(await listAccountModels(account)).toEqual([]);
  });

  it("keeps the Codex token in the account folder and reports the sign-in page", async () => {
    const onUrl = vi.fn();
    const account = await codex('fs.writeFileSync(token, "{}");');
    await loginAccount(account, { onUrl });
    expect(onUrl).toHaveBeenCalledExactlyOnceWith("https://auth.openai.com/oauth/authorize?x=1");
    expect(await readFile(join(account.folder, "config.toml"), "utf8")).toContain('cli_auth_credentials_store = "file"');
  });

  it("rejects a sign-in whose token went somewhere else", async () => {
    await expect(loginAccount(await agy("answer({ result: {} });", "true"))).rejects.toMatchObject({ kind: "not-isolated" });
  });

  it("reports failed, abandoned, and cancelled sign-ins", async () => {
    await expect(loginAccount(await codex("process.exit(1);"))).rejects.toMatchObject({ kind: "login-failed" });
    await expect(loginAccount(await agy('answer({ error: { message: "denied" } });'))).rejects.toMatchObject({ kind: "login-failed" });
    await expect(loginAccount(await agy(""), { timeoutMs: 400 })).rejects.toMatchObject({ kind: "login-timeout" });
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("cancelled")), 300);
    await expect(loginAccount(await codex("setInterval(() => {}, 1000);"), { signal: controller.signal })).rejects.toThrow("cancelled");
  });

  it("does not let API keys from the shell replace the chosen account", async () => {
    vi.stubEnv("GEMINI_API_KEY", "key");
    const account = await agy("save(); answer({ result: {} });", "fs.existsSync(token) || process.env.GEMINI_API_KEY");
    await loginAccount(account);
    await logoutAccount(account);
    expect(await accountStatus(account)).toBe("signed-out");
    expect(accountEnv("codex", "/a")).toMatchObject({ CODEX_HOME: "/a", OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined });
  });
});
