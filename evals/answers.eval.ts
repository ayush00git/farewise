import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { expect, it } from 'vitest';
import type { Field, Question, QuestionId } from '@/contract';
import { pool, understand } from './live';

/** One short reply to one question, on a three-day trip. `null` means nothing may be recorded. */
const included = { kind: 'included' };
const extra = { kind: 'extra_unstated' };
const amount = (n: number, per: string) => ({ kind: 'amount', amount: n, per });
const CASES: [QuestionId, string, Partial<Record<Field, unknown>> | null][] = [
  ['returnBilled', 'haan', { returnBilled: true }],
  ['returnBilled', 'nahi', { returnBilled: false }],
  ['returnBilled', 'जी हाँ, वो तो लगेगा ही', { returnBilled: true }],
  ['returnBilled', 'नहीं नहीं, सिर्फ जाने का', { returnBilled: false }],
  ['returnBilled', 'No, only the drop', { returnBilled: false }],
  ['returnBilled', 'gaadi khali wapas aayegi to charge lagega', { returnBilled: true }],
  ['returnBilled', 'dekhte hain', null],
  ['minKm', '300 per day', { minKm: { km: 300, per: 'day' } }],
  ['minKm', 'teen sau, roz ka', { minKm: { km: 300, per: 'day' } }],
  ['minKm', '300 kilometre har din', { minKm: { km: 300, per: 'day' } }],
  ['minKm', 'poori trip ka 500', { minKm: { km: 500, per: 'trip' } }],
  ['minKm', 'koi minimum nahi hai', { minKm: { km: 0, per: 'trip' } }],
  ['minKm', 'नहीं, जितना चलेगा उतना', { minKm: { km: 0, per: 'trip' } }],
  ['tolls', 'included hai', { tolls: included }],
  ['tolls', 'Included in the fare', { tolls: included }],
  ['stateTax', 'किराये में शामिल है', { stateTax: included }],
  ['tolls', 'नहीं, अलग से', { tolls: extra }],
  ['tolls', '400 lagega', { tolls: amount(400, 'unclear') }],
  ['tolls', 'around 600 total', { tolls: amount(600, 'trip') }],
  ['tolls', 'wo aap doge', { tolls: extra }],
  ['driverAllowance', '500 per day', { driverAllowance: amount(500, 'day') }],
  ['driverAllowance', 'तीन सौ रुपये रोज़', { driverAllowance: amount(300, 'day') }],
  ['driverAllowance', 'usi mein hai', { driverAllowance: included }],
  ['driverAllowance', 'kuch nahi', { driverAllowance: included }],
  ['nightCharge', '250 per night', { nightCharge: amount(250, 'night') }],
  ['nightCharge', 'no night charge', { nightCharge: included }],
  ['parking', 'parking aap dekh lena', { parking: extra }],
  ['parking', 'free hai', { parking: included }],
  ['stateTax', 'haan alag hai', { stateTax: extra }],
  ['stateTax', 'abhi nahi bata sakta', { stateTax: 'refused' }],
  ['gst', 'bill chahiye to 5 percent', { gst: extra }],
  ['gst', 'gst included', { gst: included }],
];

it('short answers', async () => {
  const misses = (
    await pool(CASES, 8, async ([id, text, want]) => {
      const question: Question = { kind: 'ask', quote: 'B', question: id, distanceKm: 350, why: '' };
      const r = await understand('B', text, question, undefined, 3);
      const got = Object.fromEntries(r.patches.map((p) => [p.field, 'value' in p ? p.value : 'refused' in p ? 'refused' : 'clear']));
      if (isDeepStrictEqual(got, want ?? {}) && !r.checks.length) return null;
      // Recording nothing costs a repeat question. Recording the wrong thing can cost money.
      const wrong = Object.entries(got).some(([f, v]) => !isDeepStrictEqual(v, want?.[f as Field]));
      return `${wrong ? 'WRONG' : 'miss '} ${id} "${text}": want ${JSON.stringify(want)} got ${JSON.stringify(got)}${r.checks.length ? ' + check' : ''} | ${r.terms.map((t) => `${t.label}:${t.number ?? ''}«${t.words}»`).join(' ')}`;
    })
  ).filter((x) => x !== null);
  const wrong = misses.filter((m) => m.startsWith('WRONG'));
  writeFileSync('evals/results/answers.txt', `SHORT ANSWERS: ${CASES.length - misses.length}/${CASES.length} right, ${wrong.length} recorded wrongly\n${misses.map((m) => `  ${m}\n`).join('')}`);
  expect(wrong).toEqual([]);
});
