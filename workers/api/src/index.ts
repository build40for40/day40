import { checkAdmin } from './access';
import type { Env } from './env';
import { generateDraft } from './generate';
import { adminView, buildLayout, cleanWords, getRow, publicView, type Row } from './puzzles';

const BASE = '/day40/api';

const json = (body: unknown, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache },
  });

const fail = (status: number, message: string) => json({ error: message }, status);

async function body(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Send JSON.');
  }
  const parsed = (await request.json()) as unknown;
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Send a JSON object.');
  return parsed as Record<string, unknown>;
}

async function publicRoutes(request: Request, env: Env, path: string): Promise<Response | undefined> {
  if (request.method !== 'GET') return undefined;
  if (path === '/puzzle') {
    const row = await env.DB.prepare(
      "SELECT * FROM puzzles WHERE status = 'published' ORDER BY published_at DESC LIMIT 1",
    ).first<Row>();
    return row ? json(publicView(row), 200, 'public, max-age=60') : fail(404, 'No puzzle yet.');
  }
  if (path === '/puzzles') {
    const { results } = await env.DB.prepare(
      "SELECT id, title, topic, published_at FROM puzzles WHERE status = 'published' ORDER BY published_at DESC LIMIT 50",
    ).all<{ id: string; title: string; topic: string; published_at: string }>();
    return json(
      results.map((r) => ({ id: r.id, title: r.title, topic: r.topic, publishedAt: r.published_at })),
      200,
      'public, max-age=60',
    );
  }
  const match = path.match(/^\/puzzle\/([\w-]+)$/);
  if (match) {
    const row = await getRow(env, match[1]!);
    return row && row.status === 'published'
      ? json(publicView(row), 200, 'public, max-age=60')
      : fail(404, 'No such puzzle.');
  }
  return undefined;
}

async function adminRoutes(request: Request, env: Env, path: string): Promise<Response> {
  const auth = await checkAdmin(request, env);
  if (!auth.ok) return fail(auth.status, auth.message);
  const now = () => new Date().toISOString();

  if (path === '/admin/me' && request.method === 'GET') return json({ email: auth.email });

  if (path === '/admin/puzzles' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, title, topic, status, created_at, updated_at, published_at FROM puzzles ORDER BY created_at DESC LIMIT 100',
    ).all();
    return json(results);
  }

  if (path === '/admin/puzzles' && request.method === 'POST') {
    if (!env.ANTHROPIC_API_KEY) return fail(503, 'The Anthropic key is not set on the Worker.');
    const topic = String((await body(request)).topic ?? '').trim().slice(0, 100);
    if (topic.length < 2) return fail(400, 'Give a topic.');
    const draft = await generateDraft(topic, env.ANTHROPIC_API_KEY);
    const id = crypto.randomUUID();
    const t = now();
    await env.DB.prepare(
      `INSERT INTO puzzles (id, topic, title, status, seed, words, spare, sources, layout, created_at, updated_at)
       VALUES (?, ?, ?, 'draft', 1, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        topic,
        draft.title,
        JSON.stringify(draft.words),
        JSON.stringify(draft.spare),
        JSON.stringify(draft.sources),
        JSON.stringify(draft.layout),
        t,
        t,
      )
      .run();
    const row = await getRow(env, id);
    return json({ ...adminView(row!), dropped: draft.dropped }, 201);
  }

  const match = path.match(/^\/admin\/puzzles\/([\w-]+)(?:\/(publish|unpublish))?$/);
  if (!match) return fail(404, 'Not found.');
  const id = match[1]!;
  const action = match[2];
  const row = await getRow(env, id);
  if (!row) return fail(404, 'No such puzzle.');

  if (request.method === 'GET' && !action) return json(adminView(row));

  if (request.method === 'DELETE' && !action) {
    await env.DB.prepare('DELETE FROM puzzles WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }

  if (request.method === 'POST' && action) {
    const publish = action === 'publish';
    if (publish && JSON.parse(row.layout).placements.length < 2) {
      return fail(400, 'A puzzle needs at least two crossing words to publish.');
    }
    await env.DB.prepare('UPDATE puzzles SET status = ?, published_at = ?, updated_at = ? WHERE id = ?')
      .bind(publish ? 'published' : 'draft', publish ? now() : null, now(), id)
      .run();
    return json(adminView((await getRow(env, id))!));
  }

  if (request.method === 'PUT' && !action) {
    const b = await body(request);
    const words = cleanWords(b.words);
    const spare = b.spare === undefined ? JSON.parse(row.spare) : cleanWords(b.spare);
    const seed = Number.isInteger(b.seed) ? Number(b.seed) : row.seed;
    const title = String(b.title ?? row.title).trim().slice(0, 120) || row.title;
    await env.DB.prepare(
      'UPDATE puzzles SET title = ?, seed = ?, words = ?, spare = ?, layout = ?, updated_at = ? WHERE id = ?',
    )
      .bind(
        title,
        seed,
        JSON.stringify(words),
        JSON.stringify(spare),
        JSON.stringify(buildLayout(words, seed)),
        now(),
        id,
      )
      .run();
    return json(adminView((await getRow(env, id))!));
  }

  return fail(405, 'Method not allowed.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(BASE)) return fail(404, 'Not found.');
    const path = url.pathname.slice(BASE.length).replace(/\/$/, '') || '/';
    try {
      if (path.startsWith('/admin')) return await adminRoutes(request, env, path);
      return (await publicRoutes(request, env, path)) ?? fail(404, 'Not found.');
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'Something went wrong.';
      return fail(500, message);
    }
  },
} satisfies ExportedHandler<Env>;
