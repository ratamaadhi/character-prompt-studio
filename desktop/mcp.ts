import { openAsBlob } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';
import type { Job, StartJobRequest, Upload } from '../src/server/contract.ts';
import { registerJobTools } from '../src/server/mcp-tools.ts';
import { registerWorkspaceTools } from '../src/server/mcp-workspace-tools.ts';
import { registerImagegenTools } from '../src/server/mcp-imagegen.ts';
import { registerImportTools } from '../src/server/mcp-import.ts';
import { registerAdminTools } from '../src/server/mcp-admin.ts';
import { appVersion } from './backend-address.ts';
import { BackendClient } from './backend-client.ts';
import { nodeBody } from './backend-http.ts';
import { requestDesktopOperation } from './desktop-bridge.ts';
import { registerDesktopTools } from './mcp-desktop-tools.ts';

const backend = new BackendClient();
await backend.ready();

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
    throw new Error('Backend Prompt Studio tidak dapat menyelesaikan permintaan.');
  }
  return response;
}

async function call<T>(path: string, data: FormData | object, signal?: AbortSignal): Promise<T> {
  return await (await send(path, data, signal)).json() as T;
}

function isLocalPath(path: string): boolean {
  return isAbsolute(path) && !(process.platform === 'win32' && /^[/\\]{2}/.test(path));
}

async function transferMedia(_operation: string, input: { uploadId: string; variant?: 'original' | 'preview'; destination?: string }, signal?: AbortSignal) {
  const { uploadId, variant = 'original', destination } = input;
  if (destination !== undefined && !isLocalPath(destination)) throw new Error('Gunakan path tujuan absolut di komputer ini.');
  const response = await send('/workspace/media', { uploadId, variant }, signal);
  if (!response.body) throw new Error('Isi media tidak tersedia.');
  const mimeType = response.headers.get('content-type') ?? 'application/octet-stream';
  const size = Number(response.headers.get('content-length'));
  const metadata = { uploadId, variant, mimeType, size };
  if (destination === undefined) {
    if (!mimeType.startsWith('image/') || size > 10 * 1024 * 1024) {
      await response.body.cancel();
      return metadata;
    }
    return { ...metadata, data: Buffer.from(await response.arrayBuffer()).toString('base64') };
  }

  const file = await open(destination, 'wx', 0o600).catch(async (error: NodeJS.ErrnoException) => {
    await response.body?.cancel();
    if (error.code === 'EEXIST') throw new Error('File tujuan sudah ada. Pilih nama tujuan lain.');
    throw new Error('File tujuan tidak dapat dibuat.');
  });
  try {
    await pipeline(nodeBody(response.body), file.createWriteStream(), { signal });
  } catch (error) {
    await file.close().catch(() => undefined);
    await rm(destination, { force: true });
    throw error;
  }
  return { ...metadata, exported: true };
}

const server = new McpServer({ name: 'prompt-studio', version: appVersion });
registerJobTools(server, {
  async upload(path: string) {
    if (!isLocalPath(path)) {
      throw new Error('Gunakan path absolut ke file di komputer ini.');
    }
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) throw new Error('File media tidak dapat dibaca.');
    const form = new FormData();
    form.set('file', await openAsBlob(path), basename(path));
    return call<Upload>('/upload', form);
  },
  start: (job: StartJobRequest, requestId?: string) => call<{ jobId: string }>('/start', { job, requestId }),
  get: (jobId: string) => call<Job>('/job', { jobId }),
  cancel: (jobId: string) => call<Job>('/cancel', { jobId }),
});
registerWorkspaceTools(server, call, transferMedia);
registerImagegenTools(server, call);
registerImportTools(server, call);
registerAdminTools(server, call);
registerDesktopTools(server, requestDesktopOperation);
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
