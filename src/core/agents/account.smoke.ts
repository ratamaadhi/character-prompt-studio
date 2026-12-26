// Real sign-in and sign-out of one account in a temp folder. Opens the browser; the system login is only
// read. Pick an account other than the system one: signing out may revoke shared sessions.
// Usage: node src/core/agents/account.smoke.ts codex|antigravity
import { mkdtemp, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveRunnerCommand } from "../runner/detect.ts";
import { runProcess } from "../runner/process.ts";
import { accountStatus, loginAccount, logoutAccount, type ManagedAgentId } from "./account.ts";

const id = process.argv[2] as ManagedAgentId;
const { path: command } = await resolveRunnerCommand(id);
if (!command) throw new Error(`${id} is not installed.`);
const system = async () => {
  const args = id === "codex" ? ["login", "status"] : ["login", "--status"];
  const { stdout, stderr } = await runProcess({ command, args, cwd: homedir(), signal: AbortSignal.timeout(30_000) });
  return stdout + stderr;
};

// Not the system temp folder: Codex warns about it.
const folder = await mkdtemp(join(homedir(), ".prompt-studio-account-smoke-"));
const target = { id, command, folder };
try {
  const before = await system();
  console.log(`empty: ${await accountStatus(target)}`);
  await loginAccount(target);
  console.log(`after sign-in: ${await accountStatus(target)}`);
  await logoutAccount(target);
  console.log(`after sign-out: ${await accountStatus(target)}`);
  console.log(`system login unchanged: ${await system() === before}`);
} finally {
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
