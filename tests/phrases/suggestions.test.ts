import { describe, expect, it } from 'vitest';
import type { ChargeField, Lang, Question, QuestionId, Sayable } from '../../src/contract';
import { suggest } from '../../src/phrases/suggestions';

const ask = (question: QuestionId, more: Partial<Question> = {}): Question => ({
  kind: 'ask', question, quote: 'B', distanceKm: 350, why: 'PRIVATE', ...more,
});
const charges: ChargeField[] = ['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'];
const prompts: Sayable[] = [
  { kind: 'need_price', quote: 'A' }, { kind: 'need_price', quote: 'B' },
  ask('returnBilled'), ask('minKm'), ask('pricing'), ask('what_extra'),
  ask('confirm_total', { proposedTotal: 6300 }), ask('confirm_total'), ask('confirmedTotal'),
  { kind: 'check_value', quote: 'B', field: 'pricing', amount: 80000 },
  ...charges.flatMap(field => [ask(field), ask(field, { amount: 475 })]),
];

describe.each<Lang>(['en-IN', 'hi-IN'])('tap-to-send answers in %s', lang => {
  const hi = lang === 'hi-IN';
  it('gives each question one to three distinct, short, localised replies', () => {
    for (const prompt of prompts) {
      const options = suggest(prompt, lang);
      expect(options.length).toBeGreaterThan(0);
      expect(options.length).toBeLessThanOrEqual(3);
      expect(new Set(options).size).toBe(options.length);
      for (const text of options) {
        expect(text).toBe(text.trim());
        expect(text.length).toBeLessThanOrEqual(48);
        expect(text).toMatch(hi ? /\p{Script=Devanagari}/u : /[a-z]/i);
        expect(text).not.toMatch(/PRIVATE|undefined|[?\n…]/);
      }
    }
  });

  it('offers the two demo quotes and both interpretations of the return leg', () => {
    expect(suggest({ kind: 'need_price', quote: 'A' }, lang)[0]).toBe(
      hi ? '₹8,500 में सब शामिल' : '₹8,500 all included');
    expect(suggest({ kind: 'need_price', quote: 'B' }, lang)[0]).toBe(
      hi ? '₹18 प्रति किलोमीटर, सब शामिल, मिनिमम नहीं' : '₹18/km, all included, no minimum');
    expect(suggest(ask('returnBilled'), lang)).toEqual(hi
      ? ['सिर्फ जाने का किराया', 'आने-जाने दोनों का किराया']
      : ['One way only', 'Charge for both ways']);
  });

  it('only confirms a total when a figure has been proposed', () => {
    for (const question of ['confirmedTotal', 'confirm_total'] as const) {
      expect(suggest(ask(question), lang)[0]).toContain('₹');
      expect(suggest(ask(question, { proposedTotal: 6300 }), lang)).toEqual(hi
        ? ['हाँ, यही फाइनल है', 'नहीं, और खर्चे हैं']
        : ['Yes, that’s final', 'No, there are extras']);
    }
  });

  it('answers the unit without introducing a different price', () => {
    for (const field of charges) {
      const daily = field === 'nightCharge' ? (hi ? 'हर रात के लिए' : 'Per night')
        : (hi ? 'हर दिन के लिए' : 'Per day');
      expect(suggest(ask(field, { amount: 475 }), lang)).toEqual(
        [daily, hi ? 'पूरी ट्रिप के लिए' : 'For the whole trip']);
      expect(suggest(ask(field), lang)[1]).toContain('₹500');
    }
  });

  it('keeps unrelated suggestions out of verdicts, offers and reprompts', () => {
    const others: Sayable[] = [
      { kind: 'winner', quote: 'A', savesAtLeast: 100, savesAtMost: 100, skipped: [] },
      { kind: 'tie' },
      { kind: 'conditional', a: { low: 5, high: null }, b: { low: 9, high: null } },
      { kind: 'reprompt', quote: 'B', reason: 'no_speech' },
      { kind: 'reprompt', quote: 'A', reason: 'off_topic' },
      { kind: 'counter', quote: 'B', rivalTotal: 8500, targetTotal: 8250 },
    ];
    for (const prompt of others) expect(suggest(prompt, lang)).toEqual([]);
  });
});
