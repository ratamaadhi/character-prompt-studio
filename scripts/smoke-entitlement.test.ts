import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { currentGate, readDeviceId } from '../desktop/account/entitlement.ts';
import { seedEntitlement } from './smoke-entitlement.mjs';

let dataDir: string | undefined;
afterEach(() => dataDir && rmSync(dataDir, { recursive: true, force: true }));

it('seeds a CI trial token that the app accepts for its device', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  dataDir = mkdtempSync(join(tmpdir(), 'ps-smoke-entitlement-'));
  await seedEntitlement(dataDir, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'));
  const keys = { ci: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
  expect(readDeviceId(dataDir)).toMatch(/^[0-9a-f-]{36}$/);
  expect(currentGate(dataDir, new Date(), keys)).toMatchObject({ state: 'trial' });
});

it('explains a missing CI key', async () => {
  await expect(seedEntitlement('unused', '')).rejects.toThrow(/ENTITLEMENT_CI_KEY/);
});
