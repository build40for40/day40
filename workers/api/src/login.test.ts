import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './env';
import worker from './index';

// Vite doesn't know node:sqlite yet, so ask Node for it directly.
const { DatabaseSync } = (process as any).getBuiltinModule('node:sqlite');

/** Just enough of D1, on a real SQLite with the real schema. */
function d1(): D1Database {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_puzzles.sql', '0002_quizzes.sql']) db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  const prepare = (sql: string, args: any[] = []): any => ({
    bind: (...next: any[]) => prepare(sql, next),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { prepare, batch: async (list: any[]) => Promise.all(list.map((s) => s.run())) } as unknown as D1Database;
}

let env: Env;
let sent: string[];
const CODE = '123456';
const site = 'https://build40for40.com';
const call = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`${site}/day40/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );

beforeEach(() => {
  sent = [];
  env = { DB: d1(), WORKOS_API_KEY: 'fake', WORKOS_CLIENT_ID: 'client', ADMIN_DOMAIN: 'example.com', GHOST_URL: '' };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    if (url.endsWith('/magic_auth')) {
      sent.push(body.email);
      return Response.json({ email: body.email, code: CODE }, { status: 201 });
    }
    return body.code === CODE ? Response.json({ user: { email: body.email } }) : Response.json({ code: 'nope' }, { status: 400 });
  });
});

describe('admin sign in', () => {
  it('emails the team only, answers everyone the same, and never shows the code', async () => {
    const yes = await call('/admin/login', { email: 'Ann@example.com' });
    const no = await call('/admin/login', { email: 'ann@example.org' });
    const sneaky = await call('/admin/login', { email: 'ann@example.net' });
    expect(sent).toEqual(['ann@example.com']);
    expect([yes.status, no.status, sneaky.status]).toEqual([200, 200, 200]);
    const text = await yes.text();
    expect(text).toBe(await no.text());
    expect(text).not.toContain(CODE);
  });

  it('opens the admin with the right code and shuts it again on sign out', async () => {
    expect((await call('/admin/quizzes')).status).toBe(401);
    expect((await call('/admin/verify', { email: 'ann@example.com', code: '000000' })).status).toBe(401);
    expect((await call('/admin/verify', { email: 'ann@example.org', code: CODE })).status).toBe(401);
    const res = await call('/admin/verify', { email: 'ann@example.com', code: '123 456' });
    const set = res.headers.get('set-cookie')!;
    expect(set).toMatch(/HttpOnly; Secure; SameSite=Strict/);
    const cookie = set.split(';')[0]!;
    expect((await call('/admin/quizzes', undefined, { cookie })).status).toBe(200);
    expect((await call('/admin/quizzes', { name: 'x' }, { cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('/admin/quizzes', { name: 'x' }, { cookie, origin: site })).status).toBe(201);
    await call('/admin/logout', {}, { cookie });
    expect((await call('/admin/quizzes', undefined, { cookie })).status).toBe(401);
  });

  it('lets in someone from the admins table, until they are taken off it', async () => {
    await env.DB.prepare('INSERT INTO admins (email) VALUES (?)').bind('guest@example.org').run();
    const res = await call('/admin/verify', { email: 'guest@example.org', code: CODE });
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    expect((await call('/admin/me', undefined, { cookie })).status).toBe(200);
    await env.DB.prepare('DELETE FROM admins').run();
    expect((await call('/admin/me', undefined, { cookie })).status).toBe(401);
  });

  it('stops guessing', async () => {
    const codes = [];
    for (let i = 0; i < 10; i++) codes.push((await call('/admin/verify', { email: 'ann@example.com', code: '000000' })).status);
    expect(codes).toEqual([...Array(8).fill(401), 429, 429]);
  });

  it('is shut when the key is missing', async () => {
    delete env.WORKOS_API_KEY;
    expect((await call('/admin/login', { email: 'ann@example.com' })).status).toBe(503);
    expect((await call('/admin/quizzes')).status).toBe(401);
  });
});
