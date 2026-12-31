import type { Env } from './env';
import { json, Oops, readBody, text } from './http';
import { requireAdmin, sendCode, signOut, verifyCode } from './login';
import {
  adminView, buildGrid, cleanQuestions, EMPTY, gridFits, playView, reword, shape,
  type Grid, type Row,
} from './quizzes';

const get = (env: Env, id: string) => env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(id).first<Row>();

const median = (list: number[]) => {
  if (list.length === 0) return null;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

async function statsFor(env: Env, id: string) {
  const total = await env.DB.prepare(
    `SELECT COUNT(*) AS starts, COUNT(finished_at) AS finishes, AVG(hints) AS hints,
      COALESCE(SUM(rating = 'easy'), 0) AS easy, COALESCE(SUM(rating = 'right'), 0) AS "right", COALESCE(SUM(rating = 'hard'), 0) AS hard
     FROM plays WHERE quiz_id = ?`,
  )
    .bind(id)
    .first<{ starts: number; finishes: number; hints: number | null; easy: number; right: number; hard: number }>();
  // The latest 2,000 finishes are plenty for a typical time and the hardest questions.
  const { results } = await env.DB.prepare(
    'SELECT seconds, helped FROM plays WHERE quiz_id = ? AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 2000',
  )
    .bind(id)
    .all<{ seconds: number; helped: string }>();
  const helped: Record<string, number> = {};
  for (const r of results) for (const q of JSON.parse(r.helped) as string[]) helped[q] = (helped[q] ?? 0) + 1;
  return {
    starts: total?.starts ?? 0,
    finishes: total?.finishes ?? 0,
    hints: total?.hints ?? null,
    seconds: median(results.map((r) => r.seconds)),
    ratings: { easy: total?.easy ?? 0, right: total?.right ?? 0, hard: total?.hard ?? 0 },
    helped: Object.fromEntries(Object.entries(helped).map(([q, n]) => [q, n / results.length])),
  };
}

function postUrl(value: unknown): string {
  const raw = text(value, 500);
  if (!raw) return '';
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.protocol === 'https:') return url.origin + url.pathname;
  } catch {}
  throw new Oops(400, "The post link doesn't look like a web address.");
}

export async function adminRoutes(request: Request, env: Env, path: string): Promise<Response> {
  if (request.method !== 'GET') {
    // The cookie is SameSite=Strict already. This also stops other pages posting here.
    const origin = request.headers.get('origin');
    if (origin && env.DEV_ADMIN !== '1' && origin !== new URL(request.url).origin) throw new Oops(403, 'Wrong origin.');
  }
  if (path === '/admin/login' && request.method === 'POST') return sendCode(request, env);
  if (path === '/admin/verify' && request.method === 'POST') return verifyCode(request, env);
  if (path === '/admin/logout' && request.method === 'POST') return signOut(request, env);

  const email = await requireAdmin(request, env);
  if (path === '/admin/me' && request.method === 'GET') return json({ email });
  const now = new Date().toISOString();

  if (path === '/admin/quizzes' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT q.id, q.name, q.number, q.status, q.created_at AS createdAt, q.published_at AS publishedAt,
        json_array_length(q.questions) AS questions,
        (SELECT COUNT(*) FROM plays p WHERE p.quiz_id = q.id) AS starts,
        (SELECT COUNT(finished_at) FROM plays p WHERE p.quiz_id = q.id) AS finishes
       FROM quizzes q ORDER BY q.created_at DESC LIMIT 500`,
    ).all();
    return json(results);
  }

  if (path === '/admin/quizzes' && request.method === 'POST') {
    const b = await readBody(request);
    const name = text(b.name, 80);
    if (!name) throw new Oops(400, 'Give it a name.');
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO quizzes (id, name, number, grid, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, name, text(b.number, 12).replace(/^#/, ''), JSON.stringify(EMPTY), now, now)
      .run();
    return json(adminView((await get(env, id))!), 201);
  }

  const match = path.match(/^\/admin\/quizzes\/([\w-]{1,60})(?:\/(shuffle|publish|unpublish|preview))?$/);
  if (!match) throw new Oops(404, 'Not found.');
  const id = match[1]!;
  const action = match[2];
  const row = await get(env, id);
  if (!row) throw new Oops(404, 'No such crossword.');
  const answer = async () => json({ ...adminView((await get(env, id))!), stats: await statsFor(env, id) });

  if (request.method === 'GET' && !action) return answer();
  if (request.method === 'GET' && action === 'preview') return json(playView(row, JSON.parse(row.grid)));

  if (request.method === 'DELETE' && !action) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM saves WHERE quiz_id = ?').bind(id),
      env.DB.prepare('DELETE FROM plays WHERE quiz_id = ?').bind(id),
      env.DB.prepare('DELETE FROM quizzes WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }

  if (request.method === 'PUT' && !action) {
    const b = await readBody(request);
    if (b.updatedAt !== row.updated_at) {
      throw new Oops(409, 'Someone saved this crossword in another window. Reload to get their version.');
    }
    const questions = cleanQuestions(b.questions);
    const old = JSON.parse(row.grid) as Grid;
    const grid = gridFits(old, questions) ? reword(old, questions) : buildGrid(questions, row.seed);
    // Wording fixes reach players straight away. A changed answer waits for the next publish.
    const live = row.live ? JSON.stringify(reword(JSON.parse(row.live), questions)) : null;
    await env.DB.prepare(
      'UPDATE quizzes SET name = ?, number = ?, post_url = ?, questions = ?, grid = ?, live = ?, updated_at = ? WHERE id = ?',
    )
      .bind(
        text(b.name, 80) || row.name, text(b.number, 12).replace(/^#/, ''), postUrl(b.postUrl),
        JSON.stringify(questions), JSON.stringify(grid), live, now, id,
      )
      .run();
    return answer();
  }

  if (request.method === 'POST' && action === 'shuffle') {
    const seed = row.seed + 1;
    await env.DB.prepare('UPDATE quizzes SET seed = ?, grid = ?, updated_at = ? WHERE id = ?')
      .bind(seed, JSON.stringify(buildGrid(JSON.parse(row.questions), seed)), now, id)
      .run();
    return answer();
  }

  if (request.method === 'POST' && action === 'publish') {
    const grid = JSON.parse(row.grid) as Grid;
    if (grid.placements.length === 0) throw new Oops(400, 'Add at least one question with an answer first.');
    const same = row.live !== null && shape(JSON.parse(row.live)) === shape(grid);
    await env.DB.prepare(
      "UPDATE quizzes SET live = ?, version = ?, status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?",
    )
      .bind(row.grid, same ? row.version : row.version + 1, now, now, id)
      .run();
    return answer();
  }

  if (request.method === 'POST' && action === 'unpublish') {
    await env.DB.prepare("UPDATE quizzes SET status = 'draft', updated_at = ? WHERE id = ?").bind(now, id).run();
    return answer();
  }

  throw new Oops(405, 'Method not allowed.');
}
