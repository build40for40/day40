import type { Env } from './env';

export interface Member {
  uuid: string;
  paid: boolean;
}

interface Key {
  kid?: string;
  kty: string;
  n: string;
  e: string;
}

const cache = new Map<string, { keys: Key[]; at: number }>();

const bytes = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const decode = <T>(s: string) => JSON.parse(new TextDecoder().decode(bytes(s))) as T;

async function keysFor(ghost: string, kid: string | undefined): Promise<Key[]> {
  const hit = cache.get(ghost);
  const age = hit ? Date.now() - hit.at : Infinity;
  // Ghost rotated its key? Look again, but at most once a minute.
  if (hit && age < 3_600_000 && (hit.keys.some((k) => k.kid === kid) || age < 60_000)) return hit.keys;
  const res = await fetch(`${ghost}/members/.well-known/jwks.json`, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`Ghost keys answered ${res.status}`);
  const { keys } = (await res.json()) as { keys: Key[] };
  cache.set(ghost, { keys, at: Date.now() });
  return keys;
}

/**
 * Who a Ghost entitlement token belongs to, or null if it isn't a good one. Ghost signs these for
 * integrations like ours: read only, five minutes long, and holding a random member id. The stronger
 * identity token, which can act as the member, is refused so nobody is tempted to send it here.
 */
export async function memberFrom(request: Request, env: Env): Promise<Member | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const [h, p, s] = token?.split('.') ?? [];
  if (!h || !p || !s) return null;
  try {
    const header = decode<{ alg?: string; kid?: string }>(h);
    if (header.alg !== 'RS512') return null;
    const jwk = (await keysFor(env.GHOST_URL, header.kid)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' };
    const { kty, n, e } = jwk;
    const key = await crypto.subtle.importKey('jwk', { kty, n, e }, algorithm, false, ['verify']);
    if (!(await crypto.subtle.verify(algorithm.name, key, bytes(s), new TextEncoder().encode(`${h}.${p}`)))) return null;
    const claims = decode<Record<string, unknown>>(p);
    const issuer = `${env.GHOST_URL}/members/api`;
    if (String(claims.iss).replace(/\/$/, '') !== issuer || String(claims.aud).replace(/\/$/, '') !== issuer) return null;
    if (claims.scope !== 'members:entitlements:read') return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) return null;
    if (typeof claims.member_uuid !== 'string' || !claims.member_uuid) return null;
    return { uuid: claims.member_uuid, paid: claims.paid === true };
  } catch (err) {
    console.error('Ghost token check failed', err instanceof Error ? err.message : err);
    return null;
  }
}
