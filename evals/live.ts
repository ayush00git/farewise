import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Field, Question, QuestionId, QuoteId, QuoteTerms, ValueCheck, Word } from '@/contract';
import { openQuestion, takeTurn, verdict, type Talk } from '@/components/turn';
import { LABEL_PROMPT, type LabelledTerm } from '@/server/labels';
import { label, lookAgain } from '@/server/sarvam';
import { SECOND_LOOK_PROMPT, type Item } from '@/server/second-look';
import { understand as ask } from '@/server/understand';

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

const cached = {
  label: (text: string, asked: string | null) =>
    remember(`${LABEL_PROMPT}|${asked}|${text}`, () => spaced(1100).then(() => label(text, asked))),
  lookAgain: (text: string, asked: string | null, items: Item[]) =>
    remember(`second|${SECOND_LOOK_PROMPT}|${asked}|${text}|${items}`, () => spaced(1100).then(() => lookAgain(text, asked, items))),
};

export const understand = (quote: QuoteId, text: string, question: Question | ValueCheck | undefined, words?: Word[], days = 1) =>
  ask({ quote, text, words, question, days }, cached);

export interface Turn {
  quote: QuoteId;
  text: string;
  question?: QuestionId;
  words?: Word[];
}

/** Plays a whole conversation through the same code as the page. */
export async function converse(start: Talk, turns: Turn[]) {
  let talk = start;
  const log: { terms: LabelledTerm[]; quotes: Talk['quotes']; checks: ValueCheck[] }[] = [];
  for (const [i, turn] of turns.entries()) {
    const open = openQuestion(talk);
    let question = open?.quote === turn.quote ? open : undefined;
    // A script may answer a question the engine would not have chosen.
    if (question?.kind !== 'check_value' && turn.question && question?.question !== turn.question) {
      question = { kind: 'ask', quote: turn.quote, question: turn.question, distanceKm: talk.trip.distanceKm, why: '' };
    }
    const r = await understand(turn.quote, turn.text, question, turn.words, talk.trip.days);
    talk = takeTurn(talk, turn.quote, { turnId: `t${i}`, text: turn.text }, r, question);
    log.push({ terms: r.terms, quotes: talk.quotes, checks: r.checks });
  }
  return { talk, decision: talk.pending[0]?.check ?? verdict(talk), log };
}

export function valueOf(terms: QuoteTerms, field: Field): unknown {
  const t = terms[field];
  return t.status === 'known' ? t.value : t.status;
}
