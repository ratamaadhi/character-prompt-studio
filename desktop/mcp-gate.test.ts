import { afterEach, describe, expect, it } from 'vitest';
import * as z from 'zod';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { registerJobTools } from '../src/server/mcp-tools.ts';
import { registerWorkspaceTools } from '../src/server/mcp-workspace-tools.ts';
import { registerImagegenTools } from '../src/server/mcp-imagegen.ts';
import { registerImportTools } from '../src/server/mcp-import.ts';
import { registerAdminTools } from '../src/server/mcp-admin.ts';
import { registerDesktopTools } from './mcp-desktop-tools.ts';
import type { WorkBlock } from './account/entitlement.ts';
import { OPEN_WRITE_TOOLS, gateWriteTools, writeBlockedText } from './mcp-gate.ts';

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** A real server with the gate installed before any tool, as desktop/mcp.ts does, and a client on it. */
async function connect(block: () => WorkBlock | null, register: (server: McpServer) => void) {
  const server = new McpServer({ name: 'gate-test', version: '1.0.0' });
  gateWriteTools(server, block, async () => 'en');
  register(server);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'gate-test-client', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  close = async () => void (await Promise.all([client.close(), server.close()]));
  return client;
}

function sampleTools(server: McpServer) {
  const input = { inputSchema: z.strictObject({}) };
  server.registerTool('rename_job', input, async () => text('renamed'));
  server.registerTool('list_jobs', { ...input, annotations: { readOnlyHint: true } }, async () => text('jobs'));
  server.registerTool('cancel_job', input, async () => text('cancelled'));
}

describe('gateWriteTools', () => {
  it('refuses write tools while blocked and lets them through once allowed', async () => {
    let block: WorkBlock | null = 'trial_ended';
    const client = await connect(() => block, sampleTools);
    expect(await client.callTool({ name: 'rename_job', arguments: {} })).toMatchObject({
      isError: true, content: [{ type: 'text', text: writeBlockedText('en', 'trial_ended') }],
    });
    block = null;
    expect(await client.callTool({ name: 'rename_job', arguments: {} })).toMatchObject(text('renamed'));
  });

  it('keeps read tools and the open write tools usable', async () => {
    const client = await connect(() => 'signed_out', sampleTools);
    expect(await client.callTool({ name: 'list_jobs', arguments: {} })).toMatchObject(text('jobs'));
    expect(await client.callTool({ name: 'cancel_job', arguments: {} })).toMatchObject(text('cancelled'));
  });

  it('names only real write tools as open, and gates the rest', async () => {
    const none = (() => undefined) as never;
    const locale = { getLocale: async () => 'en' as const };
    const client = await connect(() => null, server => {
      registerJobTools(server, { ...locale, upload: none, start: none, get: none, cancel: none });
      registerWorkspaceTools(server, none, none, locale);
      registerImagegenTools(server, none);
      registerImportTools(server, none, locale);
      registerAdminTools(server, none);
      registerDesktopTools(server, none);
    });
    const { tools } = await client.listTools();
    const writeTools = tools.filter(tool => !tool.annotations?.readOnlyHint).map(tool => tool.name);
    expect(writeTools).toEqual(expect.arrayContaining([...OPEN_WRITE_TOOLS]));
    expect(writeTools.filter(name => !OPEN_WRITE_TOOLS.has(name))).toEqual(expect.arrayContaining(['start_job', 'rename_job', 'upload_media']));
  });
});
