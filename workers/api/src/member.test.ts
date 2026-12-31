import { generateKeyPairSync, sign } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import { memberFrom } from './member';

const env = { GHOST_URL: 'https://ghost.test' } as Env;
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const good = {
  iss: 'https://ghost.test/members/api',
  aud: 'https://ghost.test/members/api',
  scope: 'members:entitlements:read',
  member_uuid: 'uuid-1',
  paid: true,
  exp: Math.floor(Date.now() / 1000) + 300,
};
const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const check = (claims: object, key = privateKey, header: object = { alg: 'RS512', kid: 'k1' }) => {
  const body = `${part(header)}.${part(claims)}`;
  const token = `${body}.${sign('sha512', Buffer.from(body), key).toString('base64url')}`;
  return memberFrom(new Request('https://x.test', { headers: { authorization: `Bearer ${token}` } }), env);
};

beforeAll(() => {
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig' };
  vi.stubGlobal('fetch', async () => Response.json({ keys: [jwk] }));
});

describe('memberFrom', () => {
  it('accepts a Ghost entitlement token', async () => {
    expect(await check(good)).toEqual({ uuid: 'uuid-1', paid: true });
  });
  it.each([
    ['expired', { exp: 1 }],
    ['from another site', { iss: 'https://evil.test/members/api' }],
    ['for another audience', { aud: 'https://evil.test' }],
    ['an identity token', { scope: 'members:identity' }],
    ['missing the member', { member_uuid: undefined }],
  ])('refuses one that is %s', async (_, change) => {
    expect(await check({ ...good, ...change })).toBeNull();
  });
  it('refuses a forged signature, another algorithm and no token', async () => {
    expect(await check(good, other)).toBeNull();
    expect(await check(good, privateKey, { alg: 'none', kid: 'k1' })).toBeNull();
    expect(await memberFrom(new Request('https://x.test'), env)).toBeNull();
  });
});
