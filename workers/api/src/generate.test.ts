import { describe, expect, it } from 'vitest';
import { filterCandidates } from './generate';

const sources = [
  {
    text: "Abydos is a desert planet. Jaffa are the servants of the Goa'uld. Daniel Jackson is an archaeologist.",
  },
];

describe('filterCandidates', () => {
  it('keeps a candidate whose evidence is in the source and contains the answer', () => {
    const { kept, dropped } = filterCandidates(
      [{ answer: 'Abydos', clue: 'Desert planet where it begins', evidence: 'Abydos is a desert planet.' }],
      sources,
    );
    expect(kept.map((k) => k.answer)).toEqual(['ABYDOS']);
    expect(dropped).toEqual([]);
  });

  it('drops evidence that is not in the source', () => {
    const { kept, dropped } = filterCandidates(
      [{ answer: 'Abydos', clue: 'A planet', evidence: 'Abydos has three moons and a green sky.' }],
      sources,
    );
    expect(kept).toEqual([]);
    expect(dropped[0]?.reason).toBe('evidence is not in the sources');
  });

  it("drops evidence that doesn't contain the answer", () => {
    const { dropped } = filterCandidates(
      [{ answer: 'Teal', clue: 'A colour', evidence: 'Abydos is a desert planet.' }],
      sources,
    );
    expect(dropped[0]?.reason).toBe('evidence does not contain the answer');
  });

  it('drops clues that give the answer away', () => {
    const { dropped } = filterCandidates(
      [{ answer: 'Jaffa', clue: 'The Jaffa servants', evidence: "Jaffa are the servants of the Goa'uld." }],
      sources,
    );
    expect(dropped[0]?.reason).toBe('clue gives the answer away');
  });

  it("matches answers with punctuation, like Goa'uld", () => {
    const { kept } = filterCandidates(
      [{ answer: "Goa'uld", clue: 'Snake-like masters of the Jaffa', evidence: "Jaffa are the servants of the Goa'uld." }],
      sources,
    );
    expect(kept.map((k) => k.answer)).toEqual(['GOAULD']);
  });

  it('drops duplicates and silly lengths', () => {
    const e = { clue: 'x', evidence: 'Abydos is a desert planet.' };
    const { kept, dropped } = filterCandidates(
      [{ answer: 'Abydos', ...e }, { answer: 'ABYDOS', ...e }, { answer: 'Ab', ...e }],
      sources,
    );
    expect(kept).toHaveLength(1);
    expect(dropped.map((d) => d.reason).sort()).toEqual(['answer must be 3 to 15 letters', 'duplicate']);
  });
});
