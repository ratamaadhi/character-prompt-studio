// Since 0.8.0 the packaged app refuses new work without an entitlement token (D29). The smoke tests sign
// a short trial token with the CI key (D33) for a fresh device id and put both in the data folder, the
// way the app stores them after sign-in. The private key comes from the ENTITLEMENT_CI_KEY secret.
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const LIFETIME_SECONDS = 2 * 60 * 60;

export async function seedEntitlement(dataDir, privateKey = process.env.ENTITLEMENT_CI_KEY) {
  if (!privateKey) throw new Error('ENTITLEMENT_CI_KEY is not set: the app needs a CI entitlement token since 0.8.0 (D33)');
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64'), format: 'der', type: 'pkcs8' });
  const deviceId = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signed = `${encode({ alg: 'EdDSA', typ: 'ps-entitlement+jwt', kid: 'ci' })}.${encode({
    sub: 'ci-smoke', did: deviceId, plan: 'trial', trialEndsAt: now + LIFETIME_SECONDS, updatesBelow: '2.0.0', iat: now, exp: now + LIFETIME_SECONDS,
  })}`;
  const account = join(dataDir, 'account');
  await mkdir(account, { recursive: true, mode: 0o700 });
  await writeFile(join(account, 'device-id'), deviceId, { mode: 0o600 });
  await writeFile(join(account, 'entitlement'), `${signed}.${sign(null, Buffer.from(signed), key).toString('base64url')}`, { mode: 0o600 });
}
