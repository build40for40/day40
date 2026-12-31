import { describe, expect, it } from 'vitest';
import { buildGrid, cleanQuestions, gridFits, problems, reword, shape, type Question } from './quizzes';

const q = (id: string, answer: string, clue = `Clue ${id}`): Question => ({ id, answer, clue, hint: '' });
const three = [q('a', "Bra'tac"), q('b', 'Carter'), q('c', 'Richard Dean Anderson')];

describe('questions', () => {
  it('flags what is unfinished or repeated', () => {
    expect(problems([q('a', 'Thor'), q('b', 'thor'), q('c', ''), q('d', 'Loki', ''), q('e', '!')])).toEqual({
      b: 'Same answer as another question',
      c: 'Needs an answer',
      d: 'Needs a question',
      e: 'The answer needs at least 2 letters',
    });
  });
  it('drops blank rows and gives new ids to repeated or odd ones', () => {
    const out = cleanQuestions([q('a', 'Thor'), q('a', 'Loki'), { id: 'x"y', answer: 'Odin' }, { id: 'z' }, null]);
    expect(out.map((o) => o.answer)).toEqual(['Thor', 'Loki', 'Odin']);
    expect(new Set(out.map((o) => o.id)).size).toBe(3);
    expect(out[2]!.id).toMatch(/^[\w-]+$/);
  });
});

describe('grid', () => {
  it('works with one question and leaves unfinished ones out', () => {
    const grid = buildGrid([q('a', 'Thor'), q('b', '')], 1);
    expect(grid.placements).toMatchObject([{ id: 'a', answer: 'THOR', number: 1, size: '4' }]);
  });
  it('shows word lengths and never comes out wider than it is tall', () => {
    const grid = buildGrid(three, 1);
    expect(grid.placements.find((p) => p.id === 'c')!.size).toBe('7,4,8');
    expect(grid.width).toBeLessThanOrEqual(grid.height);
  });
  it('fixes wording without moving anything', () => {
    const grid = buildGrid(three, 1);
    const fixed = [{ ...three[0]!, clue: 'Fixed' }, three[1]!, three[2]!];
    expect(gridFits(grid, fixed)).toBe(true);
    const after = reword(grid, fixed);
    expect(after.placements.find((p) => p.id === 'a')!.clue).toBe('Fixed');
    expect(shape(after)).toBe(shape(grid));
  });
  it('leaves a published clue alone when its answer changes', () => {
    const grid = buildGrid(three, 1);
    const changed = [q('a', 'Thor', 'New clue'), three[1]!, three[2]!];
    expect(gridFits(grid, changed)).toBe(false);
    expect(reword(grid, changed)).toEqual(grid);
  });
  it('lists questions that cannot join the grid', () => {
    const grid = buildGrid([q('a', 'cat'), q('b', 'act'), q('c', 'zzz')], 1);
    expect(grid.unplaced).toEqual(['c']);
    expect(gridFits(grid, [q('a', 'cat'), q('b', 'act'), q('c', 'zzz')])).toBe(true);
  });
});
