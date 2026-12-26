import { expect, it } from 'vitest';
import type { Lang, Question, QuestionId, QuoteId, ValueCheck } from '@/contract';
import { suggest } from '@/phrases/suggestions';
import { pool, understand } from './live';

/** Every bubble is sent word for word, so each one must be understood and must settle its own question. */
const ask = (question: QuestionId, more: Partial<Question> = {}): Question => ({ kind: 'ask', quote: 'B', question, distanceKm: 350, why: '', ...more });
const CHARGES = ['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'] as const;
const odd: ValueCheck = { kind: 'check_value', quote: 'B', field: 'pricing', amount: 180, patch: { field: 'pricing', value: { kind: 'per_km', rate: 180 }, evidenceText: '180 per km' } };
const PROMPTS = [
  { kind: 'need_price' as const, quote: 'A' as QuoteId },
  { kind: 'need_price' as const, quote: 'B' as QuoteId },
  ask('returnBilled'), ask('minKm'), ask('pricing'), ask('what_extra'),
  ask('confirm_total', { proposedTotal: 7300 }), ask('confirm_total'),
  ...CHARGES.map((c) => ask(c)),
  ...CHARGES.filter((c) => c !== 'gst').map((c) => ask(c, { amount: 500 })),
  odd,
];

it('understands every suggestion', async () => {
  const cases = PROMPTS.flatMap((prompt) => (['hi-IN', 'en-IN'] as Lang[]).flatMap((lang) => suggest(prompt, lang).map((text) => ({ prompt, text }))));
  const rows = await pool(cases, 4, async ({ prompt, text }) => {
    const question = prompt.kind === 'need_price' ? undefined : prompt;
    const got = await understand(prompt.quote, text, question);
    const changes = got.patches.map((p) => `${p.field}=${'value' in p ? JSON.stringify(p.value) : 'refused' in p ? 'refused' : 'clear'}`);
    const field = prompt.kind === 'need_price' ? 'pricing' : prompt.kind === 'check_value' ? prompt.field : prompt.question;
    const settled = field === 'confirm_total' || field === 'what_extra' || prompt.kind === 'check_value'
      ? !got.offTopic : got.patches.some((p) => p.field === field && 'value' in p);
    const name = prompt.kind === 'ask' ? `${prompt.question}${prompt.amount ? ' ₹500' : ''}${prompt.proposedTotal ? ' ₹7300' : ''}` : `${prompt.kind} ${prompt.quote}`;
    return { ok: settled && got.checks.length === 0, line: `${name} | ${text} | ${changes.join(' ')}${got.open ? ' OPEN' : ''}${got.final ? ' FINAL' : ''}${got.offTopic ? ' OFF TOPIC' : ''}${got.checks.length ? ' CHECK' : ''}` };
  });
  process.stderr.write(rows.map((r) => `${r.ok ? 'ok  ' : 'MISS'} ${r.line}\n`).join('') + `SUGGESTIONS: ${rows.filter((r) => r.ok).length}/${rows.length} settle their question\n`);
  expect(rows.filter((r) => !r.ok).map((r) => r.line)).toEqual([]);
});
