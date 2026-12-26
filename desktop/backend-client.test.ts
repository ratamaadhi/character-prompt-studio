import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { appVersion, backendAddress, backendProtocol, backendSurfaceHeader, writePrivateFile } from "./backend-address.ts";
import { BackendClient } from "./backend-client.ts";

const TOKEN = "a".repeat(64);
let dir: string, credential: string, server: Server;

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "backend-client-")); });
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await rm(credential, { force: true });
  await rm(dir, { recursive: true, force: true });
});

/** A running backend that needs `busyMs` before it can answer the status check. */
async function busyBackend(busyMs: number) {
  const address = await backendAddress(dir);
  credential = address.credential;
  server = createServer((request, response) => {
    if (request.headers[backendSurfaceHeader] === "app") return void response.end("page");
    setTimeout(() => response.end(JSON.stringify({ protocol: backendProtocol, version: appVersion })), busyMs);
  });
  const suffix = "b".repeat(32);
  const windows = process.platform === "win32";
  await new Promise<void>((done) => server.listen(windows ? `${address.socket}-${suffix}` : address.socket, done));
  await writePrivateFile(address.credential, windows ? `${TOKEN}\n${suffix}` : TOKEN);
}

it("waits for a backend that is busy instead of failing the page", async () => {
  await busyBackend(1_500);
  const response = await new BackendClient(dir).fetch(new Request("http://app.local/settings"));
  expect(await response.text()).toBe("page");
});
