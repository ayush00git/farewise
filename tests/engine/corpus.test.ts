import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import type { Asked, Decision, Field, QuestionId, QuoteId, TermPatch, Trip } from '../../src/contract';
import { applyPatch, decide, emptyTerms } from '../../src/engine';

interface Example {
  id: string;
  trip: Trip;
  turns: {
    quote: QuoteId;
    text: string;
    question?: QuestionId;
    expected: Partial<Record<Field, unknown>>;
  }[];
  decision: Partial<Decision>;
}

// Replay hand-labelled values to verify that every scripted question really
// follows from the previous turns. Live speech and extraction are evaluated separately.
const folder = fileURLToPath(new URL('../../evals/corpus/', import.meta.url));
const files = readdirSync(folder).filter(file => file.endsWith('.json')).sort();
it.each(files)('replays the reference terms in %s', file => {
  const example = JSON.parse(readFileSync(folder + file, 'utf8')) as Example;
  expect(file).toBe(example.id + '.json');
  const terms = { A: emptyTerms(), B: emptyTerms() };
  const asked: Asked = [];
  for (const [index, turn] of example.turns.entries()) {
    const { quote, text, question, expected } = turn;
    if (question) {
      expect(decide(example.trip, terms.A, terms.B, asked)).toMatchObject({ kind: 'ask', quote, question });
      asked.push({ quote, question });
    }
    const changes: TermPatch[] = [];
    for (const [field, value] of Object.entries(expected)) {
      expect(Object.hasOwn(terms[quote], field)).toBe(true);
      if (value === 'unknown') continue;
      const change = value === 'refused' ? { refused: true } : { value };
      changes.push({ field, ...change, evidenceText: text } as TermPatch);
    }
    terms[quote] = applyPatch(terms[quote], changes, { text, turnId: String(index) });
    for (const [field, value] of Object.entries(expected)) {
      const actual = terms[quote][field as Field];
      expect(actual.status === 'known' ? actual.value : actual.status).toEqual(value);
    }
  }
  expect(decide(example.trip, terms.A, terms.B, asked)).toMatchObject(example.decision);
});
