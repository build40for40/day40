import type { Env } from './env';
import { json, Oops, readBody, sha256, text } from './http';

const COOKIE = 'crossword_admin';
const PATH = '/day40/api/admin';
const DAYS = 30;
const HOUR = 3_600_000;

async function allowed(env: Env, email: string): Promise<boolean> {
  if (email.endsWith(`@${env.ADMIN_DOMAIN}`)) return true;
  return (await env.DB.prepare('SELECT email FROM admins WHERE email = ?').bind(email).first()) !== null;
}

/** Counts this try and refuses when there have been too many in the last hour. */
async function limit(env: Env, kind: string, email: string, perEmail: number, overall: number) {
  const now = Date.now();
  await env.DB.prepare('DELETE FROM admin_attempts WHERE at < ?').bind(now - HOUR).run();
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS total, COALESCE(SUM(email = ?), 0) AS mine FROM admin_attempts WHERE kind = ?',
  )
    .bind(email, kind)
    .first<{ total: number; mine: number }>();
  if (row && (row.mine >= perEmail || row.total >= overall)) {
    throw new Oops(429, 'Too many tries. Wait an hour and have another go.');
  }
  await env.DB.prepare('INSERT INTO admin_attempts (kind, email, at) VALUES (?, ?, ?)').bind(kind, email, now).run();
}

const workos = (path: string, env: Env, body: unknown) =>
  fetch(`https://api.workos.com/user_management/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.WORKOS_API_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=${PATH}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

const tokenOf = (request: Request) =>
  request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1];

/** Emails a code. The answer is the same whether or not the address is allowed, so it gives nothing away. */
export async function sendCode(request: Request, env: Env): Promise<Response> {
  if (!env.WORKOS_API_KEY) throw new Oops(503, "Sign in isn't set up yet: the WorkOS key is missing.");
  const email = text((await readBody(request)).email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Oops(400, "That doesn't look like an email address.");
  await limit(env, 'send', email, 5, 30);
  if (await allowed(env, email)) {
    const res = await workos('magic_auth', env, { email });
    if (!res.ok) {
      console.error('WorkOS magic_auth answered', res.status);
      throw new Oops(502, "The code didn't send. Try again in a minute.");
    }
  }
  return json({ ok: true });
}

export async function verifyCode(request: Request, env: Env): Promise<Response> {
  if (!env.WORKOS_API_KEY) throw new Oops(503, "Sign in isn't set up yet: the WorkOS key is missing.");
  const body = await readBody(request);
  const email = text(body.email, 200).toLowerCase();
  const code = text(body.code, 20).replace(/\s/g, '');
  await limit(env, 'verify', email, 8, 60);
  const wrong = new Oops(401, "That code didn't work. Check it, or ask for a new one.");
  if (!/^\d{6}$/.test(code) || !(await allowed(env, email))) throw wrong;
  const res = await workos('authenticate', env, {
    client_id: env.WORKOS_CLIENT_ID,
    client_secret: env.WORKOS_API_KEY,
    grant_type: 'urn:workos:oauth:grant-type:magic-auth:code',
    email,
    code,
  });
  if (!res.ok) {
    const why = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
    console.error('WorkOS authenticate answered', res.status, why.code ?? why.error);
    throw wrong;
  }
  const user = ((await res.json()) as { user?: { email?: string } }).user;
  if (user?.email?.toLowerCase() !== email) throw wrong;

  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO admin_sessions (token_hash, email, expires_at) VALUES (?, ?, ?)').bind(
      await sha256(token),
      email,
      now + DAYS * 24 * HOUR,
    ),
  ]);
  return json({ email }, 200, { 'set-cookie': cookie(token, DAYS * 24 * 3600) });
}

export async function signOut(request: Request, env: Env): Promise<Response> {
  const token = tokenOf(request);
  if (token) await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
}

/** Who is signed in. Checks they are still allowed, so removing someone takes effect at once. */
export async function requireAdmin(request: Request, env: Env): Promise<string> {
  if (env.DEV_ADMIN === '1') return 'dev@localhost';
  const token = tokenOf(request);
  if (token) {
    const row = await env.DB.prepare('SELECT email FROM admin_sessions WHERE token_hash = ? AND expires_at > ?')
      .bind(await sha256(token), Date.now())
      .first<{ email: string }>();
    if (row && (await allowed(env, row.email))) return row.email;
  }
  throw new Oops(401, 'Sign in first.');
}
