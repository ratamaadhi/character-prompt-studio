import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { respondToDesktopOperation } from './desktop-bridge.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })));
});

async function fixture(expiresIn = 5_000) {
  const root = await mkdtemp(join(tmpdir(), 'prompt-studio-desktop-test-'));
  roots.push(root);
  const directory = join(root, 'data');
  const request = join(root, 'request.json');
  const reply = join(root, 'reply.json');
  await mkdir(directory);
  await writeFile(request, JSON.stringify({
    operation: 'get_desktop_info', data: {}, directory, expiresAt: Date.now() + expiresIn,
  }), { mode: 0o600 });
  return { directory, request, reply, root };
}

describe('desktop bridge requests', () => {
  it('claims a request once even when delivery is concurrent or repeated', async () => {
    const { directory, request, reply } = await fixture();
    const handle = vi.fn(async () => ({ windowOpen: false }));
    const respond = () => respondToDesktopOperation(request, directory, handle);
    await Promise.all([respond(), respond(), respond()]);
    await respond();
    expect(handle).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await readFile(reply, 'utf8'))).toEqual({ result: { windowOpen: false } });
  });

  it('rejects requests from a different data directory or after the deadline', async () => {
    const first = await fixture();
    const expired = await fixture(-100);
    const handle = vi.fn();
    await respondToDesktopOperation(first.request, join(first.root, 'other'), handle);
    await respondToDesktopOperation(expired.request, expired.directory, handle);
    expect(handle).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(first.reply, 'utf8')).error).toMatch(/folder data.*berbeda/i);
    expect(JSON.parse(await readFile(expired.reply, 'utf8')).error).toMatch(/kedaluwarsa/i);
  });

  it('aborts a pending operation when the client removes its request', async () => {
    const { directory, request, reply } = await fixture();
    await respondToDesktopOperation(request, directory, async (_request, signal) => {
      await rm(request);
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      signal.throwIfAborted();
    });
    expect(JSON.parse(await readFile(reply, 'utf8')).error).toMatch(/dibatalkan/i);
  });
});
