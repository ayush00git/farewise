import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { expect, it } from 'vitest';
import type { Decision, Field, QuestionId, QuoteId, Trip } from '@/contract';
import { newTalk } from '@/components/turn';
import { emptyTerms } from '@/engine';
import { converse, pool, valueOf } from './live';

interface Conversation {
  id: string;
  trip: Trip;
  turns: { quote: QuoteId; text: string; question?: QuestionId; expected: Partial<Record<Field, unknown>> }[];
  decision: { kind: Decision['kind']; quote?: QuoteId; question?: QuestionId };
}

/** EVAL_SET=holdout or holdout2 runs conversations written after the rules they test. */
const SET = process.env.EVAL_SET ?? 'corpus';
const DIR = `evals/${SET}`;
const corpus = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as Conversation | Conversation[]);

it('written conversations', async () => {
  const lines: string[] = [];
  const results = await pool(corpus, 8, async (c) => {
    const { decision, log } = await converse(newTalk(c.trip, { A: emptyTerms(), B: emptyTerms() }), c.turns);
    const notes: string[] = [];
    c.turns.forEach((turn, i) => {
      for (const [field, want] of Object.entries(turn.expected) as [Field, unknown][]) {
        const got = valueOf(log[i]!.quotes[turn.quote], field);
        if (!isDeepStrictEqual(got, want)) {
          const held = log[i]!.checks.some((k) => k.field === field) ? ' (held for confirmation)' : '';
          notes.push(`turn ${i + 1} ${field}: want ${JSON.stringify(want)} got ${JSON.stringify(got)}${held} | "${turn.text}" | ${log[i]!.terms.map((t) => `${t.label}:${t.number ?? ''}«${t.words}»`).join(' ')}`);
        }
      }
    });
    const same =
      decision.kind === c.decision.kind &&
      (!c.decision.quote || ('quote' in decision && decision.quote === c.decision.quote)) &&
      (!c.decision.question || (decision.kind === 'ask' && decision.question === c.decision.question));
    const wrongWinner = decision.kind === 'winner' && !(c.decision.kind === 'winner' && c.decision.quote === decision.quote);
    return { id: c.id, same, wrongWinner, notes, decision, want: c.decision };
  });
  const wrong = results.filter((r) => r.wrongWinner);
  lines.push(`WRITTEN (${SET}): ${results.filter((r) => r.same).length}/${results.length} decisions right, ${results.filter((r) => r.same && !r.notes.length).length} with every term right, ${wrong.length} wrong winners`);
  for (const r of results.filter((x) => !x.same || x.notes.length)) {
    const { kind } = r.decision;
    lines.push(`\n${r.wrongWinner ? 'WRONG WINNER ' : r.same ? '' : 'MISS '}${r.id}: want ${JSON.stringify(r.want)} got ${kind}${'quote' in r.decision ? ` ${r.decision.quote}` : ''}${r.decision.kind === 'ask' ? ` ${r.decision.question}` : ''}`);
    lines.push(...r.notes.map((n) => `   ${n}`));
  }
  writeFileSync(`evals/results/${SET}.txt`, `${lines.join('\n')}\n`);
  expect(wrong.map((r) => r.id)).toEqual([]);
});
