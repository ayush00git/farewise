import { describe, expect, it } from 'vitest';
import type { Question, TermPatch, UnderstandRequest } from '@/contract';
import { toPatches } from '@/server/extract';
import { figuresIn } from '@/server/figures';
import type { Label, LabelledTerm, Per } from '@/server/labels';

const t = (words: string, label: Label, number: number | null = null, per: Per = 'not_said'): LabelledTerm => ({ words, label, number, per });
const run = (text: string, terms: LabelledTerm[], extra: Partial<UnderstandRequest> = {}) => toPatches(terms, { quote: 'B', text, ...extra });
const values = (patches: TermPatch[]) => Object.fromEntries(patches.map((p) => [p.field, 'value' in p ? p.value : 'refused' in p ? 'refused' : 'clear']));
const ask = (q: Partial<Question>): Question => ({ kind: 'ask', quote: 'B', question: 'returnBilled', distanceKm: 350, why: '', ...q });
const included = { kind: 'included' };
const extra = { kind: 'extra_unstated' };

describe('evidence', () => {
  it('drops terms whose words the driver never said', () => {
    const text = '₹18 किलोमीटर लगेगा';
    const r = run(text, [t('₹18 किलोमीटर', 'rate_per_km', 18, 'km'), t('toll free', 'toll_included'), t('', 'parking_included')]);
    expect(values(r.patches)).toEqual({ pricing: { kind: 'per_km', rate: 18 } });
  });

  it('drops a figure the driver did not say', () => {
    expect(run('₹18/km', [t('₹18/km', 'rate_per_km', 8, 'km')]).patches).toEqual([]);
  });

  it('accepts a figure said in words', () => {
    expect(values(run('Sixty rupees per kilometre', [t('Sixty rupees per kilometre', 'rate_per_km', 60, 'km')]).patches)).toEqual({ pricing: { kind: 'per_km', rate: 60 } });
    expect(run('Sixty rupees per kilometre', [t('Sixty rupees per kilometre', 'rate_per_km', 16, 'km')]).patches).toEqual([]);
  });

  it('ignores a figure taken back in the next word', () => {
    expect(run('₹18 नहीं, ₹16/km', [t('₹18', 'rate_per_km', 18, 'km')]).patches).toEqual([]);
  });

  it('asks when it cannot find the figure at all', () => {
    const r = run('purana wala rate per km', [t('purana wala rate per km', 'rate_per_km', 18, 'km')]);
    expect(r.patches).toEqual([]);
    expect(r.checks).toMatchObject([{ kind: 'check_value', field: 'pricing', amount: 18 }]);
  });

  it('holds back an absurd figure until it is confirmed', () => {
    const first = run('₹1 crore per km', [t('₹1 crore per km', 'rate_per_km', 1e7, 'km')]);
    expect(first.patches).toEqual([]);
    const check = first.checks[0]!;
    expect(values(run('haan', [], { question: check }).patches)).toEqual({ pricing: { kind: 'per_km', rate: 1e7 } });
    expect(run('nahi', [], { question: check }).patches).toEqual([]);
  });

  it('points at the moment in the recording', () => {
    const words = [['₹18', 0, 0.6], ['किलोमीटर', 0.6, 1.2], ['toll', 1.5, 1.8], ['extra', 1.8, 2.2]].map(([text, start, end]) => ({ text, start, end }) as never);
    const r = run('₹18 किलोमीटर, toll extra', [t('toll extra', 'toll_extra_unstated')], { words });
    expect(r.patches[0]).toMatchObject({ field: 'tolls', start: 1.5, end: 2.2 });
  });
});

describe('included or extra', () => {
  it('"toll aur driver sab mila ke" covers only those two', () => {
    const text = '₹18 किलोमीटर लगेगा, toll और driver सब मिला के।';
    expect(values(run(text, [t('toll और driver सब मिला के', 'everything_included')]).patches)).toEqual({ tolls: included, driverAllowance: included });
  });

  it.each(['sab kuch included', 'सब कुछ included', 'ek rupaya extra nahi', 'all inclusive', 'कुछ extra नहीं'])('"%s" covers every charge', (words) => {
    expect(run(`8500 mein, ${words}`, [t(words, 'everything_included')]).patches.filter((p) => p.field !== 'pricing')).toHaveLength(6);
  });

  it('an explicit extra beats "sab kuch included"', () => {
    const r = run('sab kuch included, bas toll alag', [t('sab kuch included', 'everything_included'), t('toll alag', 'toll_extra_unstated')]);
    expect(values(r.patches)).toMatchObject({ tolls: extra, parking: included });
  });

  it.each([
    ['toll included nahi hai', 'toll_included', extra],
    ['टोल शामिल नहीं', 'toll_included', extra],
    ['toll not included', 'toll_included', extra],
    ['toll extra nahi lagega', 'toll_extra_unstated', included],
    ['toll alag se nahi', 'toll_extra_unstated', included],
  ] as const)('reads the negation in "%s"', (words, label, value) => {
    expect(values(run(words, [t(words, label)]).patches)).toEqual({ tolls: value });
  });

  it.each([
    ['No, that does not cover everything.', 'cover everything', 'everything_included'],
    ['No, that does not cover everything.', 'No, that does not cover everything.', 'everything_included'],
    ['sab kuch included nahi hai', 'sab kuch included', 'everything_included'],
    ['sab kuch included nahi hai', 'sab kuch included nahi hai', 'everything_included'],
  ] as const)('"%s" includes nothing', (text, words, label) => {
    expect(run(text, [t(words, label)]).patches).toEqual([]);
  });

  it.each([
    ['₹18 per km, no minimum, all inclusive', 'all inclusive'],
    ['koi minimum nahi, sab kuch included', 'koi minimum nahi, sab kuch included'],
    ['कोई minimum नहीं, सब कुछ included', 'कोई minimum नहीं, सब कुछ included'],
    ['sab kuch included, kuch extra nahi', 'sab kuch included, kuch extra nahi'],
  ])('"%s" still includes everything', (text, words) => {
    expect(run(text, [t(words, 'everything_included')]).patches).toHaveLength(6);
  });

  it('a "no" about the minimum does not cancel the price', () => {
    const r = run('₹18/km, no minimum', [t('₹18/km', 'rate_per_km', 18, 'km'), t('no minimum', 'no_min_km')]);
    expect(values(r.patches)).toEqual({ pricing: { kind: 'per_km', rate: 18 }, minKm: { km: 0, per: 'trip' } });
  });

  it('sees a "nahi" the model left out of its quote', () => {
    expect(values(run('toll included nahi hai', [t('toll included', 'toll_included')]).patches)).toEqual({ tolls: extra });
    expect(values(run('toll included, koi minimum nahi', [t('toll included', 'toll_included')]).patches)).toEqual({ tolls: included });
  });

  it('does not read a GST percentage as rupees', () => {
    expect(values(run('plus 5 percent GST', [t('5 percent GST', 'gst_extra_amount', 5)]).patches)).toEqual({ gst: extra });
  });

  it('gives every item named together the same treatment', () => {
    const words = 'toll and parking extra as per actual';
    expect(values(run(words, [t(words, 'toll_extra_unstated')]).patches)).toEqual({ tolls: extra, parking: extra });
  });
});

describe('units', () => {
  it.each([
    ['driver ka 500 alag se', 'unclear'],
    ['driver ka 500 roz', 'day'],
    ['driver ka 500 har din ka', 'day'],
    ['driver ka 500 poore trip ka', 'trip'],
    ['driver का ₹500 पूरे ट्रिप का', 'trip'],
  ])('"%s" is %s, whatever the model says', (words, per) => {
    expect(values(run(words, [t(words, 'driver_allowance_extra_amount', 500, 'trip')]).patches)).toEqual({ driverAllowance: { kind: 'amount', amount: 500, per } });
  });

  it('uses the amount from our own question', () => {
    const question = ask({ question: 'driverAllowance', amount: 500 });
    expect(values(run('har din', [t('har din', 'driver_allowance_extra_amount', 500, 'day')], { question }).patches)).toEqual({ driverAllowance: { kind: 'amount', amount: 500, per: 'day' } });
  });
});

describe('distance limits', () => {
  it.each(['7000 flat up to 400 kilometres', '7000 में 400 किलोमीटर तक'])('"%s" keeps the 400 km cap', (text) => {
    expect(values(run(text, [t(text, 'flat_price', 7000, 'trip')]).patches)).toEqual({ pricing: { kind: 'flat', amount: 7000, includedKm: 400 } });
  });

  it('asks whether a minimum is per day only when the trip is longer than a day', () => {
    const terms = [t('300 km minimum', 'min_km', 300)];
    expect(values(run('300 km minimum', terms).patches)).toEqual({ minKm: { km: 300, per: 'day' } });
    const long = run('300 km minimum', terms, { days: 3 });
    expect(long.patches).toEqual([]);
    expect(long.checks).toMatchObject([{ field: 'minKm', amount: 300 }]);
  });
});

describe('short answers to "what is the minimum?"', () => {
  const question = { kind: 'ask', quote: 'B', question: 'minKm', distanceKm: 350, why: '' } as const;
  it.each([
    ['300 per day', [t('300 per day', 'driver_allowance_extra_amount', 300, 'day')], { km: 300, per: 'day' }],
    ['300 kilometre har din', [t('300 kilometre har din', 'min_km', 300, 'day'), t('300 kilometre har din', 'driver_allowance_extra_amount', 300, 'day')], { km: 300, per: 'day' }],
    ['300, poori trip ka', [t('300', 'min_km', 300), t('poori trip ka', 'driver_allowance_extra_unstated')], { km: 300, per: 'trip' }],
    ['teen sau, roz ka', [], { km: 300, per: 'day' }],
  ] as const)('"%s" sets the minimum and nothing else', (text, terms, value) => {
    const r = run(text, [...terms], { question, days: 3 });
    expect(values(r.patches)).toEqual({ minKm: value });
    expect(r.checks).toEqual([]);
  });

  it('does not take a price for a minimum', () => {
    expect(run('₹500 per day', [], { question, days: 3 }).patches).toEqual([]);
  });
});

describe('short answers about a charge', () => {
  const about = (question: 'tolls' | 'nightCharge' | 'driverAllowance') => ({ question: { kind: 'ask', quote: 'B', question, distanceKm: 350, why: '' } as const });
  it.each([
    ['tolls', 'around 600 total', [t('around 600 total', 'agrees_to_total', 600)], { kind: 'amount', amount: 600, per: 'trip' }],
    ['tolls', 'wo aap doge', [t('wo aap doge', 'refuses_to_answer')], extra],
    ['tolls', 'आपको देना होगा', [], extra],
    ['driverAllowance', 'kuch nahi', [], included],
    ['driverAllowance', 'कुछ भी नहीं लगेगा', [], included],
    ['nightCharge', 'no night charge', [t('no night charge', 'night_charge_extra_unstated')], included],
  ] as const)('%s: "%s"', (field, text, terms, value) => {
    expect(values(run(text, [...terms], about(field)).patches)).toEqual({ [field]: value });
  });

  it('still hears a refusal', () => {
    expect(run('abhi nahi bata sakta', [t('abhi nahi bata sakta', 'refuses_to_answer')], about('tolls')).patches).toMatchObject([{ field: 'tolls', refused: true }]);
  });

  it('does not take "no idea" for free', () => {
    expect(run('no idea about toll', [], about('tolls')).patches).toEqual([]);
  });
});

describe('a price and "everything included" in one breath', () => {
  it.each([
    ['₹8,800 में सब कुछ, जी।', 8800],
    ['No hidden charges. Total for this booking including everything is ₹14,600.', 14600],
    ['Twelve thousand all inclusive.', 12000],
  ])('"%s" gives both', (text, amount) => {
    const r = values(run(text, [t(text, 'everything_included', amount)]).patches);
    expect(r).toMatchObject({ pricing: { kind: 'flat', amount }, tolls: included, gst: included });
  });

  it('uses neither of two prices offered as a choice', () => {
    const r = run('Sedan 11,800 or the bigger car 15,600', [t('Sedan 11,800', 'flat_price', 11800), t('bigger car 15,600', 'flat_price', 15600)]);
    expect(values(r.patches)).toEqual({});
  });
});

describe('an old price mentioned beside the new one', () => {
  it('uses only the new one, labelled apart', () => {
    const r = run('पहले दस हज़ार बोले थे। अभी नौ हज़ार पाँच सौ में कर देंगे।', [t('पहले दस हज़ार बोले थे', 'flat_price', 10000), t('नौ हज़ार पाँच सौ में कर देंगे', 'flat_price', 9500)]);
    expect(values(r.patches)).toEqual({ pricing: { kind: 'flat', amount: 9500 } });
  });

  it('uses only the new one, labelled together', () => {
    const text = 'पहले ₹20/km कहा था, अब ₹19/km कर देंगे';
    expect(values(run(text, [t(text, 'rate_per_km', 19, 'km')]).patches)).toEqual({ pricing: { kind: 'per_km', rate: 19 } });
    expect(values(run(text, [t(text, 'rate_per_km', 20, 'km')]).patches)).toEqual({});
  });
});

describe('a yes to the total', () => {
  const question = { kind: 'ask', quote: 'B', question: 'confirm_total', distanceKm: 350, proposedTotal: 8100, why: '' } as const;
  const yes = (text: string, words: string, ...more: Parameters<typeof run>[1]) => values(run(text, [t(words, 'agrees_to_total'), ...more], { question }).patches);

  it('counts when it is plain', () => {
    expect(yes('हाँ, बिलकुल। एक पैसा भी ऊपर नहीं लगेगा।', 'हाँ, बिलकुल।')).toMatchObject({ confirmedTotal: 8100 });
  });

  it('does not count when a charge is added in the same breath', () => {
    const text = 'Yes, plus ₹700 for tolls for the whole trip.';
    expect(yes(text, 'Yes', t('₹700 for tolls for the whole trip', 'toll_extra_amount', 700, 'trip'))).toEqual({ tolls: { kind: 'amount', amount: 700, per: 'trip' } });
    expect(yes('हाँ जी, बस पार्किंग अपनी तरफ़ से दे दीजिएगा।', 'हाँ जी', t('बस पार्किंग अपनी तरफ़ से दे दीजिएगा', 'parking_extra_unstated'))).toEqual({ parking: extra });
  });
});

describe('units and figures the driver did not mean', () => {
  it('ignores a unit the driver rules out', () => {
    const text = '₹350 driver ka, for the whole trip, not per day.';
    expect(values(run(text, [t(text, 'driver_allowance_extra_amount', 350, 'trip')]).patches)).toEqual({ driverAllowance: { kind: 'amount', amount: 350, per: 'trip' } });
  });

  it('does not let one charge borrow the figure of another', () => {
    const text = 'Toll ₹200 for the trip, parking ₹900 for the trip.';
    const r = run(text, [t('Toll ₹200 for the trip', 'toll_extra_amount', 200, 'trip'), t('parking ₹900 for the trip', 'parking_extra_amount', 200, 'trip')]);
    expect(values(r.patches)).toEqual({ tolls: { kind: 'amount', amount: 200, per: 'trip' } });
  });

  it('does not read "we will settle the return later" as free', () => {
    const text = 'वापसी का हिसाब बाद में बताएँगे।';
    const question = { kind: 'ask', quote: 'B', question: 'returnBilled', distanceKm: 350, why: '' } as const;
    expect(run(text, [t(text, 'return_not_charged')], { question }).patches).toMatchObject([{ field: 'returnBilled', refused: true }]);
  });
});

describe('return billing', () => {
  it.each([
    ['सिर्फ जाने का लगेगा', 'return_not_charged', false],
    ['one side only', 'return_not_charged', false],
    ['आना जाना दोनों का लगेगा', 'return_is_charged', true],
    ['up down lagega', 'return_is_charged', true],
  ] as const)('"%s"', (words, label, value) => {
    expect(values(run(words, [t(words, label)]).patches)).toEqual({ returnBilled: value });
  });

  it('drops a label that contradicts the words', () => {
    expect(run('सिर्फ जाने का', [t('सिर्फ जाने का', 'return_is_charged')]).patches).toEqual([]);
    expect(run('आना जाना दोनों', [t('आना जाना दोनों', 'return_not_charged')]).patches).toEqual([]);
  });
});

describe('answers to our questions', () => {
  const confirm = ask({ question: 'confirm_total', proposedTotal: 6300 });

  it('a plain yes confirms the total we read out', () => {
    expect(values(run('haan pakka', [t('haan pakka', 'agrees_to_total')], { question: confirm }).patches)).toEqual({ confirmedTotal: 6300 });
  });

  it.each(['haan lekin toll alag', 'हां पर toll अलग', 'nahi nahi'])('"%s" confirms nothing', (words) => {
    expect(values(run(words, [t(words, 'agrees_to_total')], { question: confirm }).patches)).not.toHaveProperty('confirmedTotal');
  });

  it('never confirms a total we did not ask about', () => {
    expect(run('haan pakka 6300', [t('haan pakka 6300', 'agrees_to_total', 6300)]).patches).toEqual([]);
  });

  it('records a refusal against the question asked', () => {
    const r = run('abhi nahi bataunga', [t('abhi nahi bataunga', 'refuses_to_answer')], { question: ask({ question: 'tolls' }) });
    expect(values(r.patches)).toEqual({ tolls: 'refused' });
    expect(r.offTopic).toBe(false);
  });

  it('flags small talk', () => {
    expect(run('aaj mausam accha hai', []).offTopic).toBe(true);
  });
});

it.each([
  ['₹8,500 और ₹१८/km, 8.5k, 2 lakh, 3 सौ, 1,25,000', [8500, 18, 8500, 200000, 300, 125000]],
  ['Sixty rupees, not sixteen', [60, 16]],
  ['twenty five hundred', [2500]],
  ['eight thousand five hundred', [8500]],
  ['one lakh twenty thousand', [120000]],
  ['two hundred and fifty', [250]],
  ['साढ़े सात हज़ार', [7500]],
  ['saadhe aath hazaar', [8500]],
  ['अठारह रुपये, तीन सौ मिनिमम', [18, 300]],
  ['dhai sau, dedh sau, sava do sau', [250, 150, 225]],
  ['16 300', [16, 300]],
])('finds the figures in "%s"', (text, figures) => {
  expect(figuresIn(text)).toEqual(figures);
});
