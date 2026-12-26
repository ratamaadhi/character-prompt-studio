// Real install of both agents into a temp folder: official downloads (about 200 MB on macOS), no login.
// Usage: node src/core/agents/installer.smoke.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentSupported, installAgent, managedAgentPaths, MANAGED_AGENTS } from "./installer.ts";

const dir = await mkdtemp(join(tmpdir(), "agent-install-smoke-"));
try {
  await Promise.all(MANAGED_AGENTS.filter((id) => agentSupported(id)).map(async (id) => {
    const started = Date.now();
    let size = 0;
    const { version } = await installAgent(id, { dir, onProgress: (progress) => { size = progress.receivedBytes; } });
    const installed = Date.now();
    await installAgent(id, { dir });
    console.log(`${id} ${version}: ${Math.round(size / 1048576)} MB in ${((installed - started) / 1000).toFixed(1)}s, repeat ${Date.now() - installed}ms`);
  }));
  console.log(Object.keys(await managedAgentPaths(dir)).join(", "));
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
