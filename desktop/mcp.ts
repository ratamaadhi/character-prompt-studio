import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';
import { resolveLocale, translate } from '../src/core/locale.ts';
import type { Job, StartJobRequest, Upload } from '../src/server/contract.ts';
import { registerJobTools } from '../src/server/mcp-tools.ts';
import { registerWorkspaceTools, type MediaVariant } from '../src/server/mcp-workspace-tools.ts';
import { registerImagegenTools } from '../src/server/mcp-imagegen.ts';
import { registerImportTools } from '../src/server/mcp-import.ts';
import { registerAdminTools } from '../src/server/mcp-admin.ts';
import { appVersion, backendAddress, BackendUpdateError, dataDirectory, installInProgress, recordRunningUpdate } from './backend-address.ts';
import { BackendClient } from './backend-client.ts';
import { requestDesktopOperation } from './desktop-bridge.ts';
import { registerDesktopTools } from './mcp-desktop-tools.ts';
import { transferLocalMedia, uploadLocalMedia } from './mcp-local-media.ts';
import { gateWriteTools } from './mcp-gate.ts';
import { accountUrl } from './account/config.ts';
import { currentGate, workBlock } from './account/entitlement.ts';

const backend = new BackendClient();
const address = await backendAddress(dataDirectory());
try {
  await recordRunningUpdate(address);
  await backend.ready();
} catch (error) {
  // Keep stdio available so a blocked package can return the recovery instructions to Codex.
  if (!(error instanceof BackendUpdateError)) throw error;
}

async function send(path: string, data: FormData | object, signal?: AbortSignal): Promise<Response> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  const response = await backend.fetch(new Request(`http://app.local${path}`, {
    method: 'POST', body, signal,
    headers: typeof body === 'string' ? { 'content-type': 'application/json' } : undefined,
  }), 'mcp');
  if (response.status === 400) {
    const { error } = await response.json() as { error: string };
    throw new Error(error);
  }
  if (!response.ok) {
    await response.body?.cancel();
    const locale = resolveLocale(await backend.tryLocale().catch(() => undefined));
    throw new Error(
      translate(
        locale,
        'Backend Prompt Studio tidak dapat menyelesaikan permintaan.',
        'Prompt Studio backend could not complete the request.',
      ),
    );
  }
  return response;
}

async function call<T>(path: string, data: FormData | object, signal?: AbortSignal): Promise<T> {
  return await (await send(path, data, signal)).json() as T;
}

async function transferMedia(_operation: string, input: { uploadId: string; variant?: MediaVariant; destination?: string }, signal?: AbortSignal) {
  return transferLocalMedia(
    input,
    {
      getLocale: () => backend.locale(),
      fetchMedia: (uploadId, variant, reqSignal) => send('/workspace/media', { uploadId, variant }, reqSignal),
    },
    signal,
  );
}

const server = new McpServer({ name: 'prompt-studio', version: appVersion });
// Same switch as the backend worker: no account server, no gate (D29).
if (accountUrl()) gateWriteTools(server, () => workBlock(currentGate(dataDirectory())), () => backend.locale());
registerJobTools(server, {
  upload: (path: string) =>
    uploadLocalMedia(path, {
      getLocale: () => backend.locale(),
      uploadForm: (form) => call<Upload>('/upload', form),
    }),
  start: (job: StartJobRequest, requestId?: string) => call<{ jobId: string }>('/start', { job, requestId }),
  get: (jobId: string) => call<Job>('/job', { jobId }),
  cancel: (jobId: string) => call<Job>('/cancel', { jobId }),
  getLocale: () => backend.locale(),
});
registerWorkspaceTools(server, call, transferMedia, { getLocale: () => backend.locale() });
registerImagegenTools(server, call);
registerImportTools(server, call, { getLocale: () => backend.locale() });
registerAdminTools(server, call);
let installRequests = 0;
registerDesktopTools(server, async (operation, data, signal) => {
  if (operation !== 'install_update') return requestDesktopOperation(operation, data, signal);
  installRequests++;
  try { return await requestDesktopOperation(operation, data, signal); }
  finally { installRequests--; }
});
server.registerTool('get_backend_status', {
  description: 'Memeriksa versi, protokol, dan aktivitas backend lokal Prompt Studio.',
  inputSchema: z.strictObject({}),
  outputSchema: z.object({ state: z.literal('ready'), version: z.string(), protocol: z.number(), activeJobs: z.boolean() }),
  annotations: { readOnlyHint: true, openWorldHint: false },
}, async () => {
  const status = await backend.health();
  return { content: [{ type: 'text', text: JSON.stringify(status) }], structuredContent: status };
});
await server.connect(new StdioServerTransport());

// A packaged stdio process runs from the same Windows executable that NSIS needs to replace.
// An initiating tool gets time to return its response before exiting with the other sessions.
if (process.platform === 'win32' && process.versions.electron) {
  const watcher = setInterval(() => {
    if (installRequests) return;
    void installInProgress(address).then(installing => {
      if (!installing || installRequests) return;
      clearInterval(watcher);
      process.stdout.write('', () => process.exit(0));
    }).catch(() => undefined);
  }, 250);
  watcher.unref();
}
