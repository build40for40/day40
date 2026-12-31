export type Dir = 'across' | 'down';

export interface Word {
  answer: string;
  clue: string;
}

export interface Placement extends Word {
  /** Zero-based, from the top left of the trimmed grid. */
  row: number;
  col: number;
  dir: Dir;
  /** The clue number shown in the grid. An across and a down starting in one cell share a number. */
  number: number;
}

export interface Layout {
  width: number;
  height: number;
  placements: Placement[];
  /** Words that could not cross anything, in the order they were given. */
  unplaced: Word[];
}

/** Letters and digits only, uppercase, so "Chappa'ai" becomes CHAPPAAI and "SG-1" becomes SG1. */
export function normalise(answer: string): string {
  return answer
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** The letter count shown after a clue: "Richard Dean Anderson" gives "7,4,8". */
export function lengths(answer: string): string {
  return answer
    .split(/[\s\-\u2010-\u2015/]+/)
    .map((part) => normalise(part).length)
    .filter((n) => n > 0)
    .join(',');
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smaller is better. Aims for a portrait grid, because squares have to shrink to fit a phone's width. */
function bulk(height: number, width: number): number {
  const side = Math.max(height * TALL, width);
  return (side * side) / TALL + height * width;
}
const TALL = 0.7;

const key = (r: number, c: number) => `${r},${c}`;

interface Raw {
  word: Word;
  row: number;
  col: number;
  dir: Dir;
}

interface Attempt {
  raws: Raw[];
  skipped: Word[];
  area: number;
}

interface Candidate {
  row: number;
  col: number;
  dir: Dir;
  crossings: number;
}

class Grid {
  cells = new Map<string, string>();
  dirs = new Map<string, Set<Dir>>();
  minR = 0;
  maxR = 0;
  minC = 0;
  maxC = 0;

  /** How many letters the word would share with the grid, or -1 if it can't go here. */
  fit(answer: string, row: number, col: number, dir: Dir): number {
    const dr = dir === 'down' ? 1 : 0;
    const dc = dir === 'across' ? 1 : 0;
    if (this.cells.has(key(row - dr, col - dc))) return -1;
    if (this.cells.has(key(row + dr * answer.length, col + dc * answer.length))) return -1;
    let crossings = 0;
    for (let i = 0; i < answer.length; i++) {
      const r = row + dr * i;
      const c = col + dc * i;
      const there = this.cells.get(key(r, c));
      if (there !== undefined) {
        if (there !== answer[i]) return -1;
        if (this.dirs.get(key(r, c))?.has(dir)) return -1;
        crossings++;
      } else if (
        this.cells.has(key(r + dc, c + dr)) ||
        this.cells.has(key(r - dc, c - dr))
      ) {
        return -1;
      }
    }
    return crossings;
  }

  put(answer: string, row: number, col: number, dir: Dir) {
    const dr = dir === 'down' ? 1 : 0;
    const dc = dir === 'across' ? 1 : 0;
    for (let i = 0; i < answer.length; i++) {
      const r = row + dr * i;
      const c = col + dc * i;
      const k = key(r, c);
      this.cells.set(k, answer[i]!);
      const set = this.dirs.get(k) ?? new Set<Dir>();
      set.add(dir);
      this.dirs.set(k, set);
      this.minR = Math.min(this.minR, r);
      this.maxR = Math.max(this.maxR, r);
      this.minC = Math.min(this.minC, c);
      this.maxC = Math.max(this.maxC, c);
    }
  }

  areaWith(answer: string, row: number, col: number, dir: Dir): number {
    const lastR = row + (dir === 'down' ? answer.length - 1 : 0);
    const lastC = col + (dir === 'across' ? answer.length - 1 : 0);
    const h = Math.max(this.maxR, lastR) - Math.min(this.minR, row) + 1;
    const w = Math.max(this.maxC, lastC) - Math.min(this.minC, col) + 1;
    return bulk(h, w);
  }

  candidates(answer: string): Candidate[] {
    const out: Candidate[] = [];
    const seen = new Set<string>();
    for (const [k, letter] of this.cells) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      for (let i = 0; i < answer.length; i++) {
        if (answer[i] !== letter) continue;
        for (const dir of ['across', 'down'] as const) {
          const row = dir === 'down' ? r - i : r;
          const col = dir === 'across' ? c - i : c;
          const id = `${row},${col},${dir}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const crossings = this.fit(answer, row, col, dir);
          if (crossings > 0) out.push({ row, col, dir, crossings });
        }
      }
    }
    return out;
  }
}

function attempt(words: Word[], random: () => number): Attempt {
  const grid = new Grid();
  const raws: Raw[] = [];
  const skipped: Word[] = [];
  let first = true;
  for (const word of words) {
    if (first) {
      grid.put(word.answer, 0, 0, 'across');
      raws.push({ word, row: 0, col: 0, dir: 'across' });
      first = false;
      continue;
    }
    const options = grid.candidates(word.answer);
    if (options.length === 0) {
      skipped.push(word);
      continue;
    }
    let best: Candidate | undefined;
    let bestScore = Infinity;
    for (const option of options) {
      const score =
        grid.areaWith(word.answer, option.row, option.col, option.dir) -
        option.crossings * 6 +
        random() * 2;
      if (score < bestScore) {
        bestScore = score;
        best = option;
      }
    }
    if (!best) continue;
    grid.put(word.answer, best.row, best.col, best.dir);
    raws.push({ word, row: best.row, col: best.col, dir: best.dir });
  }
  const h = grid.maxR - grid.minR + 1;
  const w = grid.maxC - grid.minC + 1;
  return { raws, skipped, area: bulk(h, w) };
}

/** Fewer tries for big puzzles, which take much longer per try. */
const triesFor = (words: number) => Math.max(12, Math.min(200, Math.round(4000 / Math.max(words, 1))));

/**
 * Lays the words out on a grid. The same words and seed always give the same grid, so a "reshuffle"
 * is just a new seed. It tries many orders and keeps the one that places the most words in the
 * smallest portrait grid. Words that share no letters with the rest are returned as `unplaced`.
 */
export function layout(input: Word[], seed = 1, attempts = triesFor(input.length)): Layout {
  const seen = new Set<string>();
  const words: Word[] = [];
  for (const w of input) {
    const answer = normalise(w.answer);
    if (answer.length < 2 || seen.has(answer)) continue;
    seen.add(answer);
    words.push({ answer, clue: w.clue });
  }
  if (words.length === 0) return { width: 0, height: 0, placements: [], unplaced: [] };

  const random = rng(seed);
  const byLength = [...words].sort((a, b) => b.answer.length - a.answer.length);
  let best: Attempt | undefined;
  for (let n = 0; n < attempts; n++) {
    let order: Word[];
    if (n === 0) {
      order = byLength;
    } else {
      // Start from one of the longer words, then shuffle the rest.
      const rest = [...words];
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [rest[i], rest[j]] = [rest[j]!, rest[i]!];
      }
      const startPool = byLength.slice(0, Math.max(1, Math.ceil(words.length / 3)));
      const start = startPool[Math.floor(random() * startPool.length)]!;
      order = [start, ...rest.filter((w) => w !== start)];
    }
    const result = attempt(order, random);
    if (
      !best ||
      result.raws.length > best.raws.length ||
      (result.raws.length === best.raws.length && result.area < best.area)
    ) {
      best = result;
    }
  }
  if (!best) return { width: 0, height: 0, placements: [], unplaced: words };

  // Phones scroll down happily but not sideways, so a wide grid is turned on its side.
  const across = Math.max(...best.raws.map((r) => r.col + (r.dir === 'across' ? r.word.answer.length : 1)));
  const down = Math.max(...best.raws.map((r) => r.row + (r.dir === 'down' ? r.word.answer.length : 1)));
  const left = Math.min(...best.raws.map((r) => r.col));
  const top = Math.min(...best.raws.map((r) => r.row));
  if (best.raws.length > 1 && across - left > down - top) {
    best.raws = best.raws.map((r) => ({
      ...r,
      row: r.col,
      col: r.row,
      dir: r.dir === 'across' ? 'down' : 'across',
    }));
  }

  const minR = Math.min(...best.raws.map((r) => r.row));
  const minC = Math.min(...best.raws.map((r) => r.col));
  const placed = best.raws.map((r) => ({
    ...r.word,
    row: r.row - minR,
    col: r.col - minC,
    dir: r.dir,
  }));
  const height = Math.max(...placed.map((p) => p.row + (p.dir === 'down' ? p.answer.length : 1)));
  const width = Math.max(...placed.map((p) => p.col + (p.dir === 'across' ? p.answer.length : 1)));

  const starts = [...new Set(placed.map((p) => `${p.row},${p.col}`))]
    .map((k) => k.split(',').map(Number) as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const numberAt = new Map(starts.map(([r, c], i) => [key(r, c), i + 1]));
  const placements: Placement[] = placed
    .map((p) => ({ ...p, number: numberAt.get(key(p.row, p.col))! }))
    .sort((a, b) => a.number - b.number || (a.dir === 'across' ? -1 : 1));

  const placedAnswers = new Set(placements.map((p) => p.answer));
  const unplaced = words.filter((w) => !placedAnswers.has(w.answer));
  return { width, height, placements, unplaced };
}

/**
 * Checks a layout is a real crossword: letters agree where words cross, and every run of two or
 * more letters in the grid is one of the placed words (so no accidental extra words). Returns the
 * problems found, empty when it is fine.
 */
export function validate(l: Layout): string[] {
  const problems: string[] = [];
  const cells = new Map<string, string>();
  for (const p of l.placements) {
    for (let i = 0; i < p.answer.length; i++) {
      const r = p.row + (p.dir === 'down' ? i : 0);
      const c = p.col + (p.dir === 'across' ? i : 0);
      if (r >= l.height || c >= l.width) problems.push(`${p.answer} is outside the grid`);
      const there = cells.get(key(r, c));
      if (there !== undefined && there !== p.answer[i]) {
        problems.push(`${p.answer} clashes at ${r},${c}`);
      }
      cells.set(key(r, c), p.answer[i]!);
    }
  }
  const wanted = new Set(l.placements.map((p) => `${p.dir}:${p.row},${p.col}:${p.answer}`));
  const runs = (dir: Dir) => {
    const dr = dir === 'down' ? 1 : 0;
    const dc = dir === 'across' ? 1 : 0;
    for (const k of cells.keys()) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      if (cells.has(key(r - dr, c - dc))) continue;
      let text = '';
      let n = 0;
      while (cells.has(key(r + dr * n, c + dc * n))) {
        text += cells.get(key(r + dr * n, c + dc * n));
        n++;
      }
      if (text.length >= 2 && !wanted.has(`${dir}:${r},${c}:${text}`)) {
        problems.push(`unexpected ${dir} run ${text} at ${r},${c}`);
      }
    }
  };
  runs('across');
  runs('down');
  return problems;
}
