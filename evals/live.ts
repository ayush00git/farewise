import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { say } from '@/phrases';
import type { Asked, Decision, Field, Question, QuestionId, QuoteId, QuoteTerms, Trip, ValueCheck, Word } from '@/contract';
import { applyPatch, decide, emptyTerms } from '@/engine';
import { toPatches } from '@/server/extract';
import { LABEL_PROMPT, type LabelledTerm } from '@/server/labels';
import { label } from '@/server/sarvam';

try {
  process.loadEnvFile('.env');
} catch {
  // The key may already be in the environment.
}

const CACHE = 'evals/results/cache';
mkdirSync(CACHE, { recursive: true });

/** Remembers live answers on disk, so only new or changed cases cost time and credits. */
export async function remember<T>(key: string, live: () => Promise<T>): Promise<T> {
  const file = `${CACHE}/${createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    const value = await live();
    writeFileSync(file, JSON.stringify(value));
    return value;
  }
}

/** Runs jobs a few at a time and under the account's requests-per-minute limit. */
export async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]!);
      }
    }),
  );
  return out;
}

let gate = Promise.resolve();
const spaced = (ms: number) => (gate = gate.then(() => new Promise((r) => setTimeout(r, ms))));

export async function understand(quote: QuoteId, text: string, question: Question | ValueCheck | undefined, words?: Word[], days = 1) {
  const asked = question ? say(question, 'hi-IN') : null;
  const terms = await remember<LabelledTerm[]>(`${LABEL_PROMPT}|${asked}|${text}`, async () => {
    await spaced(1100);
    return label(text, asked);
  });
  return { terms, ...toPatches(terms, { quote, text, words, question, days }) };
}

export interface Turn {
  quote: QuoteId;
  text: string;
  question?: QuestionId;
  words?: Word[];
}

/** Plays a whole conversation the way the app does. */
export async function converse(trip: Trip, turns: Turn[]) {
  const quotes: Record<QuoteId, QuoteTerms> = { A: emptyTerms(), B: emptyTerms() };
  const asked: Asked = [];
  let check: ValueCheck | undefined;
  const log: { terms: LabelledTerm[]; quotes: Record<QuoteId, QuoteTerms>; checks: ValueCheck[] }[] = [];
  for (const [i, turn] of turns.entries()) {
    const open = decide(trip, quotes.A, quotes.B, asked);
    let question: Question | ValueCheck | undefined = check;
    if (!question && turn.question) {
      question =
        open.kind === 'ask' && open.quote === turn.quote && open.question === turn.question
          ? open
          : { kind: 'ask', quote: turn.quote, question: turn.question, distanceKm: trip.distanceKm, why: '' };
    }
    const r = await understand(turn.quote, turn.text, question, turn.words, trip.days);
    quotes[turn.quote] = applyPatch(quotes[turn.quote], r.patches, { turnId: `t${i}`, text: turn.text });
    if (question?.kind === 'ask') asked.push({ quote: question.quote, question: question.question });
    check = r.checks[0];
    log.push({ terms: r.terms, quotes: { ...quotes }, checks: r.checks });
  }
  const decision: Decision | ValueCheck = check ?? decide(trip, quotes.A, quotes.B, asked);
  return { quotes, decision, log };
}

export function valueOf(terms: QuoteTerms, field: Field): unknown {
  const t = terms[field];
  return t.status === 'known' ? t.value : t.status;
}
