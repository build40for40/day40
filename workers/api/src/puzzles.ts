import { layout, normalise, type Layout } from 'crossword';
import type { DraftWord } from './generate';
import type { Env } from './env';

export interface Row {
  id: string;
  topic: string;
  title: string;
  status: 'draft' | 'published';
  seed: number;
  words: string;
  spare: string;
  sources: string;
  layout: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface Source {
  title: string;
  url: string;
}

export const MAX_WORDS = 40;

/** Cleans a list of words from the admin page: normalised answers, capped lengths, no duplicates. */
export function cleanWords(input: unknown): DraftWord[] {
  if (!Array.isArray(input)) throw new Error('words must be a list');
  const seen = new Set<string>();
  const out: DraftWord[] = [];
  for (const raw of input) {
    if (typeof raw !== 'object' || raw === null) continue;
    const w = raw as Record<string, unknown>;
    const answer = normalise(String(w.answer ?? ''));
    const clue = String(w.clue ?? '').trim().slice(0, 200);
    const evidence = String(w.evidence ?? '').trim().slice(0, 600);
    if (answer.length < 2 || answer.length > 20 || seen.has(answer)) continue;
    seen.add(answer);
    out.push({ answer, clue, evidence });
  }
  if (out.length > MAX_WORDS) throw new Error(`At most ${MAX_WORDS} words.`);
  return out;
}

export const buildLayout = (words: DraftWord[], seed: number): Layout =>
  layout(words.map(({ answer, clue }) => ({ answer, clue })), seed);

export function adminView(row: Row) {
  return {
    id: row.id,
    topic: row.topic,
    title: row.title,
    status: row.status,
    seed: row.seed,
    words: JSON.parse(row.words) as DraftWord[],
    spare: JSON.parse(row.spare) as DraftWord[],
    sources: JSON.parse(row.sources) as Source[],
    layout: JSON.parse(row.layout) as Layout,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  };
}

export function publicView(row: Row) {
  const l = JSON.parse(row.layout) as Layout;
  return {
    id: row.id,
    title: row.title,
    topic: row.topic,
    width: l.width,
    height: l.height,
    placements: l.placements.map((p) => ({
      number: p.number,
      dir: p.dir,
      row: p.row,
      col: p.col,
      answer: p.answer,
      clue: p.clue,
    })),
    sources: JSON.parse(row.sources) as Source[],
    publishedAt: row.published_at,
  };
}

export const getRow = (env: Env, id: string) =>
  env.DB.prepare('SELECT * FROM puzzles WHERE id = ?').bind(id).first<Row>();
