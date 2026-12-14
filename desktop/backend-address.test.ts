import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  appVersion, assertBackendAvailable, backendAddress, installInProgress, installingMessage, readBackendEndpoint,
  recordInstalledVersion, recordRunningUpdate, recoverInterruptedUpdate, supersededMessage, updateFence, updateInProgress,
} from './backend-address.ts';
import { loadSettings, saveSettings } from './updater/settings.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })));
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'prompt-studio-address-test-'));
  roots.push(root);
  return {
    ...await backendAddress(root),
    pause: join(root, 'update'),
    updateLock: join(root, 'update.sqlite'),
    credential: join(root, 'endpoint'),
  };
}

/** Holds the update lock in another process, the way the old app does from beforeInstall until it quits. */
async function updaterProcess(lock: string) {
  const child = spawn(process.execPath, ['-e', `
    const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]);
    db.exec('BEGIN IMMEDIATE');
    process.stdout.write('locked');
    setInterval(() => {}, 1000);
  `, lock], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const exited = once(child, 'exit');
  await once(child.stdout, 'data');
  return { exit: async () => { child.kill(); await exited; } };
}

const installFence = `${appVersion}\ninstall\n1\nlease`;

describe('backend install fence', () => {
  it('keeps the fence while the updater owns the lock and after it exits, until a desktop start recovers it', async () => {
    const address = await fixture();
    const updater = await updaterProcess(address.updateLock);
    try {
      await writeFile(address.pause, installFence);
      expect(await recoverInterruptedUpdate(address)).toBe(false);
      expect(await installInProgress(address)).toBe(true);
    } finally {
      await updater.exit();
    }
    // The lock ends with the updater process, before an installer or swap helper finishes.
    // Headless clients keep treating the version as being installed.
    expect(await updateInProgress(address)).toBe(true);
    await expect(assertBackendAvailable(address)).rejects.toThrow(installingMessage);
    expect(await recoverInterruptedUpdate(address)).toBe(true);
    expect(await updateInProgress(address)).toBe(false);
    await expect(assertBackendAvailable(address)).resolves.toBeUndefined();
  });

  it('recovers regardless of the recorded owner PID, including one that was reused', async () => {
    const address = await fixture();
    await writeFile(address.pause, `${appVersion}\ninstall\n${process.pid}\nlease`);
    expect(await recoverInterruptedUpdate(address)).toBe(true);
    expect(await updateFence(address)).toEqual({ state: 'none' });
  });

  it('keeps another version’s fence and distinguishes a regular temporary pause from an install', async () => {
    const address = await fixture();
    await writeFile(address.pause, '9.9.9-other\ninstall\n999999');
    expect(await recoverInterruptedUpdate(address)).toBe(false);
    expect(await updateInProgress(address)).toBe(false);
    expect(await installInProgress(address)).toBe(false);
    await writeFile(address.pause, `${appVersion}\n${Date.now() + 30_000}`);
    expect(await updateInProgress(address)).toBe(true);
    expect(await installInProgress(address)).toBe(false);
    expect(await recoverInterruptedUpdate(address)).toBe(false);
    expect(await updateInProgress(address)).toBe(true);
  });

  it('keeps an older extracted copy stopped with instructions once a newer version started after its update', async () => {
    const address = await fixture();
    await writeFile(address.pause, '0.4.0\ninstall\n1\nlease');
    await recordInstalledVersion(address, '0.5.0');
    expect(await updateFence(address, '0.4.0', true)).toEqual({ state: 'superseded', version: '0.5.0' });
    // A deliberate start of the old copy does not lift the marker or the old fence.
    expect(await recoverInterruptedUpdate(address, '0.4.0', true)).toBe(false);
    expect(await updateFence(address, '0.4.0', true)).toEqual({ state: 'superseded', version: '0.5.0' });
    expect(await updateFence(address, '0.4.0', false)).toEqual({ state: 'installing' });
    // The new version's own later fences do not unblock the old copy.
    await writeFile(address.pause, '0.5.0\ninstall\n1\nlease');
    expect(await updateFence(address, '0.4.0', true)).toEqual({ state: 'superseded', version: '0.5.0' });
    expect(await updateFence(address, '0.5.0', true)).toEqual({ state: 'installing' });
    // The marker only moves forward.
    await recordInstalledVersion(address, '0.4.1');
    expect(await updateFence(address, '0.4.1', true)).toEqual({ state: 'superseded', version: '0.5.0' });
    await recordInstalledVersion(address, '0.6.0');
    expect(await updateFence(address, '0.5.0', true)).toEqual({ state: 'superseded', version: '0.6.0' });
    expect(await updateFence(address, '0.6.0', true)).toEqual({ state: 'none' });
    expect(supersededMessage('0.6.0', '0.5.0')).toMatch(/ekstrak ulang.*sesi Codex baru/s);
  });

  it('serializes completed versions and remembers the newest one separately from temporary IPC files', async () => {
    const address = await fixture();
    expect(address.installedVersion).toBe(join(address.dataDirectory, 'updater-installed-version'));
    await Promise.all(['0.6.0', '0.5.1', '0.5.0'].map(version => recordInstalledVersion(address, version)));
    await rm(address.pause, { force: true });
    expect(await updateFence(address, '0.4.0', true)).toEqual({ state: 'superseded', version: '0.6.0' });
  });

  it('records the update when the new packaged MCP starts before desktop, without clearing the pending record', async () => {
    const address = await fixture();
    const pending = { version: appVersion, at: new Date().toISOString() };
    saveSettings(address.dataDirectory, { allowPrerelease: null, failedVersions: [], pending });
    await writeFile(address.pause, '0.0.0\ninstall\n1\nlease');
    await recordRunningUpdate(address, false);
    expect(await updateFence(address, '0.0.0', true)).toEqual({ state: 'installing' });
    await recordRunningUpdate(address, true);
    expect(await updateFence(address, '0.0.0', true)).toEqual({ state: 'superseded', version: appVersion });
    expect(loadSettings(address.dataDirectory).pending).toEqual(pending);
  });
});

it('validates backend endpoint discovery and limits Windows suffixes to the expected pipe', async () => {
  const address = await fixture();
  const token = 'a'.repeat(64);
  const suffix = 'b'.repeat(32);
  await writeFile(address.credential, token);
  expect(await readBackendEndpoint(address)).toEqual({ token, socket: address.socket });
  await writeFile(address.credential, `${token}\n${suffix}`);
  expect(await readBackendEndpoint(address)).toEqual(process.platform === 'win32'
    ? { token, socket: `${address.socket}-${suffix}` }
    : undefined);
  await writeFile(address.credential, `${token}\nnot-a-local-suffix`);
  expect(await readBackendEndpoint(address)).toBeUndefined();
});
