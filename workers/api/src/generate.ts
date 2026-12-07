import { layout, normalise, type Layout } from 'crossword';
import { askForJson } from './claude';
import { fetchSources, type Source } from './wikipedia';

export interface DraftWord {
  answer: string;
  clue: string;
  /** A sentence copied from the source that backs the answer. Shown to the admin when editing. */
  evidence: string;
}

export interface Candidate extends DraftWord {}

export interface Draft {
  title: string;
  words: DraftWord[];
  spare: DraftWord[];
  sources: { title: string; url: string }[];
  layout: Layout;
  dropped: { answer: string; reason: string }[];
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The mechanical half of fact checking. A candidate survives only if its evidence is really in the
 * sources, the evidence contains the answer, and the clue doesn't give the answer away.
 */
export function filterCandidates(
  candidates: Candidate[],
  sources: Pick<Source, 'text'>[],
): { kept: DraftWord[]; dropped: { answer: string; reason: string }[] } {
  const haystack = squash(sources.map((s) => s.text).join(' '));
  const kept: DraftWord[] = [];
  const dropped: { answer: string; reason: string }[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    const answer = normalise(c.answer);
    const evidence = c.evidence?.trim() ?? '';
    const clue = c.clue?.trim() ?? '';
    const drop = (reason: string) => dropped.push({ answer: c.answer, reason });
    if (answer.length < 3 || answer.length > 15) drop('answer must be 3 to 15 letters');
    else if (seen.has(answer)) drop('duplicate');
    else if (!clue) drop('no clue');
    else if (squash(evidence).length < 12 || !haystack.includes(squash(evidence)))
      drop('evidence is not in the sources');
    else if (!squash(evidence).replace(/ /g, '').includes(answer.toLowerCase()))
      drop('evidence does not contain the answer');
    else if (answer.length >= 4 && normalise(clue).includes(answer)) drop('clue gives the answer away');
    else {
      seen.add(answer);
      kept.push({ answer, clue, evidence });
    }
  }
  return { kept, dropped };
}

const GENERATE_SYSTEM = `You write crossword puzzles for fans of a topic.
Use ONLY the source text you are given. Never use your own memory for facts.
For each entry give: a single-word answer (letters only: drop spaces, apostrophes and hyphens, so "Chappa'ai" is CHAPPAAI), a short clue, and an evidence sentence copied word for word from the source that proves the answer.
Prefer concrete things a fan would know: characters, places, species, objects, episode titles, organisations. Avoid opinions, dates and anything that needs counting.
Clues must not contain the answer or a form of it. Keep clues under 14 words, friendly and a little playful. Mix easy and harder entries.`;

const VERIFY_SYSTEM = `You are a strict fact checker for crossword clues.
For each entry decide whether the clue is correct and unambiguous for the answer, judged only against the source text. Mark ok false if the clue is wrong, could fit a different answer, or relies on something the source does not say. Be harsh: a wrong clue ruins a crossword.`;

interface GenerateOutput {
  title: string;
  entries: Candidate[];
}
interface VerifyOutput {
  verdicts: { answer: string; ok: boolean; reason: string }[];
}

export async function generateDraft(topic: string, apiKey: string, wanted = 22): Promise<Draft> {
  const sources = await fetchSources(topic);
  if (sources.length === 0) throw new Error(`Wikipedia has nothing on "${topic}".`);
  const material = sources.map((s) => `# ${s.title}\n${s.text}`).join('\n\n');

  const generated = await askForJson<GenerateOutput>(
    apiKey,
    GENERATE_SYSTEM,
    `Topic: ${topic}\n\nWrite 32 entries and a short, fun puzzle title.\n\nSOURCE TEXT\n${material}`,
    {
      name: 'crossword_entries',
      description: 'The crossword entries and the puzzle title.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          entries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                answer: { type: 'string' },
                clue: { type: 'string' },
                evidence: { type: 'string' },
              },
              required: ['answer', 'clue', 'evidence'],
            },
          },
        },
        required: ['title', 'entries'],
      },
    },
  );

  const mechanical = filterCandidates(generated.entries ?? [], sources);

  const verified = await askForJson<VerifyOutput>(
    apiKey,
    VERIFY_SYSTEM,
    `Topic: ${topic}\n\nENTRIES\n${mechanical.kept
      .map((k) => `${k.answer} | ${k.clue}`)
      .join('\n')}\n\nSOURCE TEXT\n${material}`,
    {
      name: 'verdicts',
      description: 'A verdict for every entry.',
      input_schema: {
        type: 'object',
        properties: {
          verdicts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                answer: { type: 'string' },
                ok: { type: 'boolean' },
                reason: { type: 'string' },
              },
              required: ['answer', 'ok', 'reason'],
            },
          },
        },
        required: ['verdicts'],
      },
    },
    4000,
  );
  const bad = new Map(
    (verified.verdicts ?? []).filter((v) => !v.ok).map((v) => [normalise(v.answer), v.reason]),
  );
  const dropped = [...mechanical.dropped];
  const good = mechanical.kept.filter((k) => {
    const reason = bad.get(k.answer);
    if (reason !== undefined) dropped.push({ answer: k.answer, reason: `fact check: ${reason}` });
    return reason === undefined;
  });

  const words = good.slice(0, wanted);
  const spare = good.slice(wanted);
  return {
    title: generated.title?.trim() || `${topic} crossword`,
    words,
    spare,
    sources: sources.map(({ title, url }) => ({ title, url })),
    layout: layout(words),
    dropped,
  };
}
