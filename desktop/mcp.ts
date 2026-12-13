import { openAsBlob } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import type { Job, StartJobRequest, Upload } from '../src/server/contract.ts';
import { registerJobTools } from '../src/server/mcp-tools.ts';
import { appVersion } from './backend-address.ts';
import { BackendClient } from './backend-client.ts';

const backend = new BackendClient();
await backend.ready();

async function call<T>(path: string, data: FormData | object): Promise<T> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  const response = await backend.fetch(new Request(`http://app.local${path}`, {
    method: 'POST', body,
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
  return await response.json() as T;
}

const server = new McpServer({ name: 'prompt-studio', version: appVersion });
registerJobTools(server, {
  async upload(path: string) {
    if (!isAbsolute(path) || (process.platform === 'win32' && path.startsWith('\\\\'))) {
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
await server.connect(new StdioServerTransport());
