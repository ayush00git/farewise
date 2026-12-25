import { describe, expect, it, vi } from 'vitest';
import type { TermPatch } from '@/contract';
import type { LabelledTerm } from '@/server/labels';
import { readVerdicts, type Verdicts } from '@/server/second-look';
import { understand } from '@/server/understand';

const t = (words: string, label: LabelledTerm['label'], number: number | null = null): LabelledTerm => ({ words, label, number, per: 'not_said' });
const kinds = (patches: TermPatch[]) => Object.fromEntries(patches.map((p) => [p.field, 'value' in p && typeof p.value === 'object' && 'kind' in p.value ? p.value.kind : 'other']));

async function hear(text: string, terms: LabelledTerm[], verdicts: Verdicts | Error = {}) {
  const lookAgain = vi.fn(async () => {
    if (verdicts instanceof Error) throw verdicts;
    return Object.entries(verdicts).map(([item, answer]) => ({ item, words: text, answer }));
  });
  const result = await understand({ quote: 'B', text }, { label: async () => terms, lookAgain });
  return { ...result, lookAgain };
}

describe('the second look', () => {
  const unusual = '₹12.25/km, सभी चार्ज रेट में ही हैं';
  const terms = [t('₹12.25/km', 'rate_per_km', 12.25), t('सभी चार्ज रेट में ही हैं', 'everything_included')];

  it('settles a way of saying "all included" that our rules do not know', async () => {
    const r = await hear(unusual, terms, { everything_else: 'included' });
    expect(r.lookAgain).toHaveBeenCalledWith(unusual, null, ['everything_else']);
    expect(kinds(r.patches)).toMatchObject({ pricing: 'per_km', tolls: 'included', gst: 'included' });
  });

  it.each([['unsure', { everything_else: 'not_said' }], ['down', new Error('timeout')]] as const)('leaves the charges unknown when it is %s', async (_, verdicts) => {
    expect(kinds((await hear(unusual, terms, verdicts)).patches)).toEqual({ pricing: 'per_km' });
  });

  it('is not used when the words are plain', async () => {
    expect((await hear('₹18/km, sab kuch included, toll alag', [t('₹18/km', 'rate_per_km', 18), t('sab kuch included', 'everything_included'), t('toll alag', 'toll_extra_unstated')])).lookAgain).not.toHaveBeenCalled();
  });

  it('can turn a mislabelled extra into included, but a doubtful extra stays extra', async () => {
    const mine = 'पार्किंग मेरे ज़िम्मे';
    expect(kinds((await hear(mine, [t(mine, 'parking_extra_unstated')], { parking: 'included' })).patches)).toEqual({ parking: 'included' });
    expect(kinds((await hear(mine, [t(mine, 'parking_extra_unstated')], new Error('timeout'))).patches)).toEqual({ parking: 'extra_unstated' });
  });
});

describe('proof for "included"', () => {
  const read = (message: string, words: string) => readVerdicts(message, ['everything_else'], [{ item: 'everything_else', words, answer: 'included' }]).everything_else;
  it.each([
    ['इसमें सभी खर्चे आ जाते हैं।', 'इसमें सभी खर्चे आ जाते हैं'],
    ['Aapko ek paisa aur nahi dena padega', 'Aapko ek paisa aur nahi dena padega'],
  ])('accepts "%s"', (message, words) => expect(read(message, words)).toBe('included'));
  it.each([
    ['a bare price', 'Paanch sau, poori trip ka', 'Paanch sau, poori trip ka'],
    ['words he never said', '₹9,000 lagega', 'sab kuch included'],
    ['no words at all', '₹9,000 lagega', ''],
    ['a figure of speech', 'Full trip ka 8000, all in all achhi deal hai', 'all in all achhi deal hai'],
    ['the customer paying', 'Baaki sab aapka', 'Baaki sab aapka'],
  ])('does not accept %s', (_, message, words) => expect(read(message, words)).toBe('not_said'));
});

describe('"sab" beside named charges', () => {
  const bold: Verdicts = { everything_else: 'included' };
  it.each([
    ['7200 flat, toll aur driver sab mila ke.', [t('7200 flat', 'flat_price', 7200), t('toll aur driver sab mila ke', 'everything_included')]],
    ['₹7,400 में टोल और ड्राइवर सब मिला के।', [t('₹7,400 में', 'flat_price', 7400), t('टोल और ड्राइवर सब मिला के', 'everything_included')]],
    ['Toll aur driver, sab mila ke 7400', [t('sab mila ke 7400', 'flat_price', 7400), t('Toll', 'toll_included'), t('driver', 'driver_allowance_included')]],
  ])('"%s" covers only those, even if the model says otherwise', async (text, terms) => {
    const got = kinds((await hear(text, terms, { ...bold, toll: 'included', driver_allowance: 'included' })).patches);
    expect(got.gst).toBeUndefined();
    expect(got.parking).toBeUndefined();
  });

  it('covers everything when the model missed "sab mila ke" beside the price', async () => {
    const got = await hear('Saara mila ke 24500 laga lo', [t('24500', 'flat_price', 24500)], bold);
    expect(kinds(got.patches)).toMatchObject({ pricing: 'flat', gst: 'included', tolls: 'included' });
  });

  it('knows "uske baad kuch nahi" without asking', async () => {
    const r = await hear('17100, night ka 565 har raat ka. Bas, uske baad kuch nahi.', [t('17100', 'flat_price', 17100), t('night ka 565 har raat ka', 'night_charge_extra_amount', 565)]);
    expect(kinds(r.patches)).toMatchObject({ nightCharge: 'amount', tolls: 'included' });
    expect(r.lookAgain).not.toHaveBeenCalled();
  });
});
