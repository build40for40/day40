import type { Env } from './env';
import { json, Oops, readBody } from './http';
import { memberFrom } from './member';
import { playView, type Grid, type Row } from './quizzes';

const find = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM quizzes WHERE id = ? AND status = 'published' AND live IS NOT NULL").bind(id).first<Row>();

const whole = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0;

/** Keeps only what a save should hold, so nobody can park anything else in the database. */
function cleanState(input: unknown, grid: Grid) {
  const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const ids = new Set(grid.placements.map((p) => p.id));
  const letters: Record<string, string> = {};
  if (typeof raw.letters === 'object' && raw.letters !== null) {
    for (const [k, v] of Object.entries(raw.letters).slice(0, 5000)) {
      if (/^\d{1,3},\d{1,3}$/.test(k) && typeof v === 'string' && /^[A-Z0-9]$/.test(v)) letters[k] = v;
    }
  }
  const list = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ids.has(x)))] : [];
  return {
    letters,
    helped: list(raw.helped),
    shown: list(raw.shown),
    hints: whole(raw.hints, 9999),
    seconds: whole(raw.seconds, 360_000),
    done: raw.done === true,
    play: typeof raw.play === 'string' && /^[\w-]{8,40}$/.test(raw.play) ? raw.play : '',
    rating: ['easy', 'right', 'hard'].includes(raw.rating as string) ? (raw.rating as string) : '',
    at: whole(raw.at, 1e14),
  };
}

export async function playRoutes(request: Request, env: Env, path: string): Promise<Response | undefined> {
  if (path === '/play' && request.method === 'GET') {
    const row = await env.DB.prepare(
      "SELECT * FROM quizzes WHERE status = 'published' AND live IS NOT NULL ORDER BY published_at DESC LIMIT 1",
    ).first<Row>();
    if (!row) throw new Oops(404, 'No crossword is live yet.');
    return json(playView(row, JSON.parse(row.live!)), 200, { 'cache-control': 'public, max-age=30' });
  }

  const match = path.match(/^\/play\/([\w-]{1,60})(?:\/(event|save))?$/);
  if (!match) return undefined;
  const row = await find(env, match[1]!);
  if (!row) throw new Oops(404, "This crossword isn't live at the moment.");
  const grid = JSON.parse(row.live!) as Grid;

  if (!match[2] && request.method === 'GET') {
    return json(playView(row, grid), 200, { 'cache-control': 'public, max-age=30' });
  }

  if (match[2] === 'event' && request.method === 'POST') {
    const b = await readBody(request);
    const play = typeof b.play === 'string' && /^[\w-]{8,40}$/.test(b.play) ? b.play : '';
    if (!play) throw new Oops(400, 'Missing play id.');
    const now = new Date().toISOString();
    const statements = [
      env.DB.prepare('INSERT OR IGNORE INTO plays (id, quiz_id, version, started_at) VALUES (?, ?, ?, ?)').bind(
        play, row.id, row.version, now,
      ),
    ];
    if (b.type === 'finish') {
      const state = cleanState(b, grid);
      statements.push(
        env.DB.prepare(
          'UPDATE plays SET finished_at = ?, seconds = ?, hints = ?, helped = ? WHERE id = ? AND quiz_id = ? AND finished_at IS NULL',
        ).bind(now, state.seconds, state.hints, JSON.stringify(state.helped), play, row.id),
      );
    }
    if (b.type === 'rate' && ['easy', 'right', 'hard'].includes(b.rating as string)) {
      statements.push(
        env.DB.prepare('UPDATE plays SET rating = ? WHERE id = ? AND quiz_id = ?').bind(b.rating as string, play, row.id),
      );
    }
    await env.DB.batch(statements);
    return json({ ok: true });
  }

  if (match[2] === 'save') {
    const member = await memberFrom(request, env);
    if (!member) throw new Oops(401, 'Sign in to save.');
    if (request.method === 'GET') {
      const save = await env.DB.prepare('SELECT state FROM saves WHERE member = ? AND quiz_id = ? AND version = ?')
        .bind(member.uuid, row.id, row.version)
        .first<{ state: string }>();
      return json({ version: row.version, state: save ? JSON.parse(save.state) : null });
    }
    if (request.method === 'PUT') {
      const b = await readBody(request);
      if (b.version !== row.version) throw new Oops(409, 'This crossword has been updated. Reload to get the new one.');
      const state = cleanState(b.state, grid);
      // Two devices open at once: the newer change wins, whichever order they arrive in.
      await env.DB.prepare(
        `INSERT INTO saves (member, quiz_id, version, state, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (member, quiz_id, version) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at
         WHERE excluded.updated_at >= saves.updated_at`,
      )
        .bind(member.uuid, row.id, row.version, JSON.stringify(state), Math.min(state.at, Date.now() + 60_000))
        .run();
      return json({ ok: true });
    }
  }
  throw new Oops(405, 'Method not allowed.');
}
