import type { Env } from './env';

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

let cache: { domain: string; keys: Jwk[]; at: number } | undefined;

const b64 = (s: string): Uint8Array<ArrayBuffer> => {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function keysFor(domain: string): Promise<Jwk[]> {
  if (cache && cache.domain === domain && Date.now() - cache.at < 10 * 60_000) return cache.keys;
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access keys answered ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  cache = { domain, keys: body.keys, at: Date.now() };
  return body.keys;
}

export type AdminCheck =
  | { ok: true; email: string }
  | { ok: false; status: 401 | 403 | 503; message: string };

/**
 * Admin routes are only for people Cloudflare Access let in. Access signs a JWT for every request
 * it lets through, and this checks that signature, the audience and the expiry, so a request that
 * reaches the Worker some other way is still refused.
 */
export async function checkAdmin(request: Request, env: Env): Promise<AdminCheck> {
  if (env.DEV_ADMIN === '1') return { ok: true, email: 'dev@localhost' };
  const domain = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (!domain || !aud) {
    return { ok: false, status: 503, message: "Admin sign in isn't set up yet." };
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { ok: false, status: 401, message: 'Sign in with Cloudflare Access.' };
  try {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) return { ok: false, status: 401, message: 'Bad token.' };
    const header = JSON.parse(new TextDecoder().decode(b64(h))) as { kid?: string; alg?: string };
    if (header.alg !== 'RS256') return { ok: false, status: 401, message: 'Bad token.' };
    const jwk = (await keysFor(domain)).find((k) => k.kid === header.kid);
    if (!jwk) return { ok: false, status: 401, message: 'Unknown key.' };
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      b64(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    if (!valid) return { ok: false, status: 401, message: 'Bad signature.' };
    const claims = JSON.parse(new TextDecoder().decode(b64(p))) as {
      aud?: string | string[];
      exp?: number;
      iss?: string;
      email?: string;
    };
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(aud)) return { ok: false, status: 403, message: 'Wrong audience.' };
    if (claims.iss !== `https://${domain}`) return { ok: false, status: 403, message: 'Wrong issuer.' };
    if (!claims.exp || claims.exp * 1000 < Date.now()) {
      return { ok: false, status: 401, message: 'Token expired.' };
    }
    return { ok: true, email: claims.email ?? 'admin' };
  } catch {
    return { ok: false, status: 401, message: 'Could not check the token.' };
  }
}
