import { layout, lengths, normalise } from 'crossword';
import { text } from './http';

export interface Question {
  id: string;
  /** As typed, so "Bra'tac" keeps its apostrophe in the admin. */
  answer: string;
  clue: string;
  hint: string;
}

export interface Placed {
  id: string;
  number: number;
  dir: 'across' | 'down';
  row: number;
  col: number;
  /** Letters and digits only: one character per square. */
  answer: string;
  /** Shown after the clue, like "4,3". */
  size: string;
  clue: string;
  hint: string;
}

export interface Grid {
  width: number;
  height: number;
  placements: Placed[];
  /** Ids of finished questions that share no letters with the rest, so aren't on the grid. */
  unplaced: string[];
}

export interface Row {
  id: string;
  name: string;
  number: string;
  post_url: string;
  credit: string;
  seed: number;
  questions: string;
  grid: string;
  live: string | null;
  version: number;
  status: 'draft' | 'published';
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export const MAX_QUESTIONS = 120;
export const EMPTY: Grid = { width: 0, height: 0, placements: [], unplaced: [] };

export function cleanQuestions(input: unknown): Question[] {
  if (!Array.isArray(input)) return [];
  const ids = new Set<string>();
  const out: Question[] = [];
  for (const raw of input.slice(0, MAX_QUESTIONS)) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    let id = text(r.id, 40);
    if (!/^[\w-]+$/.test(id) || ids.has(id)) id = crypto.randomUUID();
    ids.add(id);
    const q = { id, answer: text(r.answer, 60), clue: text(r.clue, 400), hint: text(r.hint, 300) };
    if (q.answer || q.clue || q.hint) out.push(q);
  }
  return out;
}

/** What's wrong with each question, by id. Only questions with no problem go on the grid. */
export function problems(questions: Question[]): Record<string, string> {
  const out: Record<string, string> = {};
  const seen = new Set<string>();
  for (const q of questions) {
    const answer = normalise(q.answer);
    if (!q.answer) out[q.id] = 'Needs an answer';
    else if (answer.length < 2) out[q.id] = 'The answer needs at least 2 letters';
    else if (seen.has(answer)) out[q.id] = 'Same answer as another question';
    else if (!q.clue) out[q.id] = 'Needs a question';
    if (answer) seen.add(answer);
  }
  return out;
}

export function buildGrid(questions: Question[], seed: number): Grid {
  const bad = problems(questions);
  const byAnswer = new Map(questions.filter((q) => !bad[q.id]).map((q) => [normalise(q.answer), q]));
  const l = layout([...byAnswer].map(([answer, q]) => ({ answer, clue: q.clue })), seed);
  return {
    width: l.width,
    height: l.height,
    placements: l.placements.map((p) => {
      const q = byAnswer.get(p.answer)!;
      const { number, dir, row, col, answer } = p;
      return { id: q.id, number, dir, row, col, answer, size: lengths(q.answer), clue: q.clue, hint: q.hint };
    }),
    unplaced: l.unplaced.map((w) => byAnswer.get(w.answer)!.id),
  };
}

/** Puts edited wording into a grid without moving anything. Questions whose answer changed are left alone. */
export function reword(grid: Grid, questions: Question[]): Grid {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return {
    ...grid,
    placements: grid.placements.map((p) => {
      const q = byId.get(p.id);
      if (!q || !q.clue || normalise(q.answer) !== p.answer) return p;
      return { ...p, clue: q.clue, hint: q.hint, size: lengths(q.answer) };
    }),
  };
}

/** True when the grid still holds exactly the finished questions, so it doesn't need rebuilding. */
export function gridFits(grid: Grid, questions: Question[]): boolean {
  const bad = problems(questions);
  const want = questions.filter((q) => !bad[q.id]).map((q) => `${q.id}:${normalise(q.answer)}`);
  const byId = new Map(questions.map((q) => [q.id, normalise(q.answer)]));
  const have = [
    ...grid.placements.map((p) => `${p.id}:${p.answer}`),
    ...grid.unplaced.map((id) => `${id}:${byId.get(id)}`),
  ];
  return want.length === have.length && want.sort().join() === have.sort().join();
}

/** Two grids play the same when every answer sits in the same squares, whatever the wording. */
export const shape = (grid: Grid) =>
  JSON.stringify(grid.placements.map((p) => [p.id, p.dir, p.row, p.col, p.answer]).sort());

export function adminView(row: Row) {
  const questions = JSON.parse(row.questions) as Question[];
  const grid = JSON.parse(row.grid) as Grid;
  const live = row.live ? (JSON.parse(row.live) as Grid) : null;
  return {
    id: row.id,
    name: row.name,
    number: row.number,
    postUrl: row.post_url,
    credit: row.credit,
    questions,
    problems: problems(questions),
    grid,
    status: row.status,
    version: row.version,
    /** The grid has moved on since players got their copy. */
    pending: row.status === 'published' && live !== null && shape(live) !== shape(grid),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  };
}

export function playView(row: Row, grid: Grid) {
  return {
    id: row.id,
    name: row.name,
    number: row.number,
    postUrl: row.post_url,
    credit: row.credit,
    version: row.version,
    width: grid.width,
    height: grid.height,
    placements: grid.placements,
  };
}
