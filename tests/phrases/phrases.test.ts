import { describe, expect, it } from 'vitest';
import type { Lang, Question, QuestionId, Sayable, ValueCheck } from '../../src/contract';
import { reason, say, show } from '../../src/phrases';
import { km, money } from '../../src/phrases/numbers';

const ask = (question: QuestionId, more: Partial<Question> = {}): Question => ({
  kind: 'ask', quote: 'B', distanceKm: 350, question, why: 'NEVER READ THIS', ...more,
});
const questions: QuestionId[] = [
  'pricing', 'minKm', 'returnBilled', 'driverAllowance', 'tolls', 'parking', 'stateTax',
  'nightCharge', 'gst', 'confirmedTotal', 'confirm_total', 'what_extra',
];
const answers: Sayable[] = [
  { kind: 'winner', quote: 'A', savesAtLeast: 4100, savesAtMost: null,
    skipped: [{ quote: 'B', field: 'parking', reason: 'NEVER READ THIS' }] },
  { kind: 'winner', quote: 'B', savesAtLeast: 2200, savesAtMost: 2200, skipped: [] },
  { kind: 'winner', quote: 'B', savesAtLeast: 200, savesAtMost: 450, skipped: [] },
  { kind: 'conditional', a: { low: 1, high: null }, b: { low: 0, high: null } },
  { kind: 'conditional', a: { low: 8500, high: 8500 }, b: { low: 0, high: null },
    threshold: { quote: 'B', below: 8500 } },
  { kind: 'tie' },
  { kind: 'need_price', quote: 'B' },
  { kind: 'reprompt', quote: 'A', reason: 'no_speech' },
  { kind: 'reprompt', quote: 'B', reason: 'off_topic' },
  { kind: 'check_value', quote: 'A', field: 'minKm', amount: 1700 },
  { kind: 'check_value', quote: 'A', field: 'parking', amount: 20000 },
  { kind: 'counter', quote: 'B', targetTotal: 8400, rivalTotal: 8500 },
  { kind: 'winner', quote: 'A', savesAtLeast: 250, savesAtMost: null,
    skipped: [{ quote: 'B', field: 'minKm', reason: 'NEVER READ THIS' }] },
];

describe.each<Lang>(['en-IN', 'hi-IN'])('speech in %s', lang => {
  const hi = lang === 'hi-IN';
  it.each(questions)('asks about %s in a self-contained question', id => {
    const line = say(ask(id), lang);
    expect(line).toContain('?');
    expect(line).toMatch(hi ? /[अ-ह]/ : /[a-z]/);
    expect(line).not.toMatch(/undefined|NEVER READ|NaN/);
  });
  it('uses localised templates for every outcome, without copying driver text', () => {
    for (const item of answers) {
      const line = say(item, lang);
      expect(line).toMatch(hi ? /[अ-ह]/ : /[a-z]/);
      expect(line).not.toMatch(/undefined|NEVER READ|NaN|[0-9₹]/);
      expect(line.length).toBeLessThan(260);
    }
  });
  it('pronounces the trip distance, uncertain amount and proposed total', () => {
    expect(say(ask('returnBilled'), lang)).toContain(hi ? 'तीन सौ पचास किलोमीटर' : 'three hundred fifty kilometres');
    expect(say(ask('driverAllowance', { amount: 500 }), lang)).toContain(hi ? 'पाँच सौ रुपये' : 'five hundred rupees');
    const final = say(ask('confirm_total', { proposedTotal: 6300 }), lang);
    expect(final).toContain(hi ? 'छह हज़ार तीन सौ रुपये' : 'six thousand three hundred rupees');
    expect(final).toContain(hi ? 'सारे खर्चे' : 'all other charges');
  });
  it('distinguishes a guaranteed lower bound from an exact saving', () => {
    expect(say(answers[0]!, lang)).toContain(hi ? 'कम से कम' : 'at least');
    expect(say(answers[1]!, lang)).not.toContain(hi ? 'कम से कम' : 'at least');
    expect(say(answers[2]!, lang)).toContain(hi ? 'से चार सौ पचास रुपये तक' : 'to four hundred fifty rupees');
  });
  it('repeats a suspect rate with the correct unit', () => {
    const check: Sayable = { kind: 'check_value', quote: 'B', field: 'pricing', amount: 10000000,
      patch: { field: 'pricing', value: { kind: 'per_km', rate: 10000000 }, evidenceText: 'NEVER READ THIS' } };
    expect(say(check, lang)).toContain(hi ? 'एक करोड़ रुपये प्रति किलोमीटर' : 'one crore rupees per kilometre');
    expect(say(check, lang)).not.toContain('NEVER READ');
    expect(say(answers[9]!, lang)).not.toMatch(/rupee|रुप/);
  });

  it('asks about nights for an overnight charge and days for the driver allowance', () => {
    expect(say(ask('nightCharge', { amount: 500 }), lang)).toContain(hi ? 'हर रात' : 'per night');
    expect(say(ask('driverAllowance', { amount: 500 }), lang)).toContain(hi ? 'हर दिन' : 'per day');
  });
});

it('speaks paise, Indian number groupings and fractional distances', () => {
  expect(money(0.01, 'en-IN')).toBe('one paisa');
  expect(money(1.01, 'hi-IN')).toBe('एक रुपया और एक पैसा');
  expect(money(12600.5, 'en-IN')).toBe('twelve thousand six hundred rupees and fifty paise');
  expect(money(150000, 'hi-IN')).toBe('एक लाख पचास हज़ार रुपये');
  expect(money(8500, 'hi-IN')).toBe('आठ हज़ार पाँच सौ रुपये');
  expect(km(1.25, 'hi-IN')).toBe('एक दशमलव दो पाँच किलोमीटर');
  for (let n = 0; n < 100; n++) expect(money(n, 'hi-IN')).not.toMatch(/undefined|[a-z]/);
});

describe.each<Lang>(['hi-IN', 'en-IN'])('on-screen notation in %s', lang => {
  it('keeps driver names in Latin script and groups amounts using Indian notation', () => {
    expect(show(answers[1]!, lang)).toContain('Driver B');
    expect(show(answers[1]!, lang)).toContain('₹2,200');
    expect(show(answers[4]!, lang)).toContain('₹8,500');
    expect(show(answers[6]!, lang)).toContain('Driver B');
    expect(show(ask('confirm_total', { proposedTotal: 123456.75 }), lang)).toContain('₹1,23,456.75');
    expect(show(ask('returnBilled'), lang)).toContain('350 km');
    expect(show(ask('driverAllowance', { amount: 500 }), lang)).toContain('₹500');
  });

  it('distinguishes a rate, a minimum and a flat price', () => {
    const check: ValueCheck = { kind: 'check_value', quote: 'B', field: 'pricing', amount: 18,
      patch: { field: 'pricing', value: { kind: 'per_km', rate: 18 }, evidenceText: 'NEVER READ THIS' } };
    expect(show(check, lang)).toContain('₹18/km');
    expect(show(check, lang)).not.toContain('NEVER READ');
    expect(show({ ...check, patch: undefined }, lang)).not.toContain('/km');
    expect(show(answers[9]!, lang)).toContain('1,700 km');
    expect(show(answers[9]!, lang)).not.toContain('₹');
    expect(show({ ...check, field: 'tolls', amount: 0.75,
      patch: { field: 'tolls', value: { kind: 'amount', amount: 0.75, per: 'km' }, evidenceText: '' },
    }, lang)).toContain('₹0.75/km');
  });

  const inputs = [...answers, ...questions.map(id => ask(id)), ask('confirm_total', { proposedTotal: 6300 }),
    ask('driverAllowance', { amount: 500 })];

  it('separates sentences in display and speech', () => {
    for (const input of inputs) {
      for (const render of [show, reason, say]) {
        expect.soft(render(input, lang)).not.toMatch(/[.!?।]\p{L}/u);
      }
    }
  });

  it('keeps the verdict to one sentence and gives the reason separately', () => {
    const winner: Sayable = { kind: 'winner', quote: 'A', savesAtLeast: 250, savesAtMost: null,
      skipped: [{ quote: 'B', field: 'tolls', reason: 'NEVER READ THIS' }] };
    expect(show(winner, lang)).toBe(lang === 'hi-IN'
      ? 'Driver A के साथ कम से कम ₹250 की बचत होगी।'
      : 'You save at least ₹250 with Driver A.');
    const why = reason(winner, lang);
    expect(why).toContain(lang === 'hi-IN' ? 'टोल' : 'toll');
    expect(why).toBe(why.trim());
    expect(say(winner, lang)).toBe(say({ ...winner, skipped: [] }, lang) + ' ' + why);
  });

  it('keeps the reason empty when there is nothing to explain', () => {
    for (const input of inputs) {
      const why = reason(input, lang);
      if (input.kind !== 'winner' || !input.skipped.length) expect(why).toBe('');
      else expect(why.trim()).not.toBe('');
    }
  });

  it('preserves the combined wording across speech and display for every outcome', () => {
    for (const input of inputs) {
      const line = [show(input, lang), reason(input, lang)].filter(Boolean).join(' ');
      expect(line).not.toMatch(/undefined|NaN|NEVER READ/);
      const spoken = line
        .replace(/₹(\d+(?:,\d+)*(?:\.\d+)?)/g, (_, n: string) => money(Number(n.replaceAll(',', '')), lang))
        .replace(/([\d,]+) km/g, (_, n: string) => km(Number(n.replaceAll(',', '')), lang))
        .replace('Driver A', lang === 'hi-IN' ? 'ड्राइवर ए' : 'Driver A')
        .replace('Driver B', lang === 'hi-IN' ? 'ड्राइवर बी' : 'Driver B');
      expect(spoken).toBe(say(input, lang));
    }
  });
});

it('shows the exact saving without repeating the driver or the explanation', () => {
  expect(show(answers[1]!, 'en-IN')).toBe('You save ₹2,200 with Driver B.');
  expect(show(answers[1]!, 'hi-IN')).toBe('Driver B के साथ ₹2,200 की बचत होगी।');
});

it('renders a directly shareable offer that distinguishes the rival price from the request', () => {
  const offer: Sayable = { kind: 'counter', quote: 'B', targetTotal: 8400, rivalTotal: 8500 };
  expect(show(offer, 'en-IN')).toBe('Hi, I’ve been quoted ₹8,500 for the same trip. Could you do ₹8,400 including all charges?');
  expect(show(offer, 'hi-IN')).toBe('नमस्ते जी, मुझे इसी ट्रिप के लिए ₹8,500 का रेट मिला है। क्या आप सारे खर्चे मिलाकर ₹8,400 में कर देंगे?');
});
