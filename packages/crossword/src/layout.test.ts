import { describe, expect, it } from 'vitest';
import { layout, lengths, normalise, validate, type Word } from './layout';

const words = (list: string[]): Word[] => list.map((answer) => ({ answer, clue: `Clue for ${answer}` }));

const sg1 = words([
  'JACKSON', 'ONEILL', 'CARTER', 'TEALC', 'HAMMOND', 'ABYDOS', 'GOAULD', 'TOKRA', 'ASGARD', 'JAFFA',
  'CHEVRON', 'ATLANTIS', 'APOPHIS', 'THOR', 'ZATARC', 'NOX', 'REPLICATOR', 'ORI', 'ANUBIS', 'STARGATE',
]);

describe('normalise', () => {
  it('keeps letters and digits, uppercase, without accents', () => {
    expect(normalise("Chappa'ai")).toBe('CHAPPAAI');
    expect(normalise("O'Neill")).toBe('ONEILL');
    expect(normalise('Té’alc')).toBe('TEALC');
    expect(normalise('Daniel Jackson')).toBe('DANIELJACKSON');
    expect(normalise('SG-1')).toBe('SG1');
  });
  it('counts the letters in each word', () => {
    expect(lengths('Richard Dean Anderson')).toBe('7,4,8');
    expect(lengths("Bra'tac")).toBe('6');
    expect(lengths('Sci-Fi')).toBe('3,2');
  });
});

describe('layout', () => {
  it('makes a valid crossword from a realistic word list', () => {
    const l = layout(sg1);
    expect(validate(l)).toEqual([]);
    expect(l.placements.length).toBeGreaterThanOrEqual(15);
    expect(l.placements.length + l.unplaced.length).toBe(sg1.length);
  });

  it('is the same for the same seed and different for another', () => {
    expect(layout(sg1, 7)).toEqual(layout(sg1, 7));
    const a = JSON.stringify(layout(sg1, 1).placements);
    const others = [2, 3, 4, 5].map((s) => JSON.stringify(layout(sg1, s).placements));
    expect(others.some((o) => o !== a)).toBe(true);
  });

  it('stays valid across many seeds', () => {
    for (let seed = 1; seed <= 25; seed++) expect(validate(layout(sg1, seed, 40))).toEqual([]);
  });

  it('numbers clues in reading order and shares a number between an across and a down', () => {
    const l = layout(sg1);
    const starts = new Map<string, number>();
    for (const p of l.placements) {
      const k = `${p.row},${p.col}`;
      expect(starts.get(k) ?? p.number).toBe(p.number);
      starts.set(k, p.number);
    }
    const ordered = [...starts.entries()].sort((a, b) => {
      const [ar, ac] = a[0].split(',').map(Number) as [number, number];
      const [br, bc] = b[0].split(',').map(Number) as [number, number];
      return ar - br || ac - bc;
    });
    expect(ordered.map(([, n]) => n)).toEqual(ordered.map((_, i) => i + 1));
  });

  it('returns words that share no letters as unplaced', () => {
    const l = layout(words(['CAT', 'ACT', 'ZZZ']));
    expect(l.unplaced.map((w) => w.answer)).toEqual(['ZZZ']);
    expect(validate(l)).toEqual([]);
  });

  it('drops duplicates and answers that are too short', () => {
    const l = layout(words(['TOKRA', 'tokra', 'A', 'ASGARD']));
    expect(l.placements.map((p) => p.answer).sort()).toEqual(['ASGARD', 'TOKRA']);
  });

  it('handles an empty list and a single word', () => {
    expect(layout([])).toEqual({ width: 0, height: 0, placements: [], unplaced: [] });
    const one = layout(words(['ABYDOS']));
    expect(one.placements).toHaveLength(1);
    expect(one.width).toBe(6);
    expect(one.height).toBe(1);
  });

  it('validate catches a hand-made clash', () => {
    const l = layout(words(['CAT', 'ACT']));
    const broken = { ...l, placements: l.placements.map((p, i) => (i === 1 ? { ...p, answer: 'ZZZ' } : p)) };
    expect(validate(broken).length).toBeGreaterThan(0);
  });
});
