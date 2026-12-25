import { describe, expect, it } from 'vitest';
import type { QuoteId, Trip } from '@/contract';
import { editTrip, newTalk, openQuestion, promptFor, takeTurn, type Talk } from '@/components/turn';
import { emptyTerms } from '@/engine';
import type { LabelledTerm, Per } from '@/server/labels';
import { understand } from '@/server/understand';

/**
 * Whole conversations through everything but the model, whose answers are written out here.
 * Codex found these in review. Each one used to end in a wrong or unproven winner.
 */
const l = (label: LabelledTerm['label'], words: string, number: number | null = null, per: Per = 'not_said'): LabelledTerm => ({ label, words, number, per });
const flat = (n: number, words = `₹${n}`) => l('flat_price', words, n, 'trip');
const rate = (n: number) => l('rate_per_km', `₹${n}/km`, n, 'km');
const all = (words = 'all inclusive') => l('everything_included', words);
type Reply = [text: string, terms?: LabelledTerm[], second?: { item: string; words: string; answer: string }[]];
type Step = Reply | ((t: Talk) => Talk);

async function talk(trip: Partial<Trip>, a: number, steps: Step[]) {
  const days = trip.days ?? 1;
  let t = newTalk({ distanceKm: 350, type: 'round_trip', days, nights: days - 1, ...trip }, { A: emptyTerms(), B: emptyTerms() });
  let n = 0;
  const say = async (quote: QuoteId, [text, terms = [], second = []]: Reply) => {
    const open = openQuestion(t);
    const question = open?.quote === quote ? open : undefined;
    const answer = await understand({ quote, text, question, days: t.trip.days }, {
      label: async () => terms,
      lookAgain: async () => second,
    });
    t = takeTurn(t, quote, { turnId: `t${n++}`, text }, answer, question);
  };
  await say('A', [`₹${a} all inclusive`, [flat(a), all()]]);
  for (const s of steps) {
    if (typeof s === 'function') t = s(t);
    else await say('B', s);
  }
  return t;
}

const base: Reply = ['₹7800 all inclusive', [flat(7800), all()]];
const pack: Reply = ['₹7800 for 300 km, ₹20/km beyond that, all inclusive', [flat(7800), l('flat_covers_km', '300 km', 300), l('flat_extra_per_km', '₹20/km beyond that', 20, 'km'), all()]];
const exceptToll: Reply = ['₹7800 all inclusive except toll', [flat(7800), all('all inclusive except toll'), l('toll_extra_unstated', 'except toll')]];
const minimum: Reply = ['₹18/km, 200 km minimum, all inclusive', [rate(18), l('min_km', '200 km minimum', 200), all()]];

describe('names the right winner', () => {
  it.each<[string, Partial<Trip>, number, Step[], QuoteId, number]>([
    ['a toll "for the entire 350 km trip" is not per km', {}, 8500,
      [['₹7800 all inclusive except toll, toll ₹300 for the entire 350 km trip.', [flat(7800), all('all inclusive except toll'), l('toll_extra_amount', 'toll ₹300 for the entire 350 km trip', 300, 'trip')]]], 'B', 400],
    ['a night halt "once for the whole trip" is not per night', { distanceKm: 800, days: 4 }, 18500,
      [['₹17500, night halt ₹500 once for the whole trip. Everything else included.', [flat(17500), l('night_charge_extra_amount', 'night halt ₹500 once for the whole trip', 500, 'trip'), all('Everything else included')]]], 'B', 500],
    ['a daily allowance does not make the minimum daily', { days: 3 }, 8500,
      [['₹14/km all inclusive', [rate(14), all()]], ['Minimum 400 km for the whole trip. Driver ₹300 each day extra.', [l('min_km', 'Minimum 400 km for the whole trip', 400, 'trip'), l('driver_allowance_extra_amount', 'Driver ₹300 each day extra', 300, 'day')]]], 'B', 2000],
    ['"I cover the rest" keeps a toll named earlier', {}, 8500,
      [['₹7800 and ₹1000 toll for the whole trip', [flat(7800), l('toll_extra_amount', '₹1000 toll for the whole trip', 1000, 'trip')]], ['I cover the rest.', [all('I cover the rest')]]], 'A', 300],
    ['"I cover the rest" keeps a toll named beside it', {}, 8500,
      [['₹7800. Toll ₹1000 for the trip, I cover the rest.', [flat(7800), l('toll_extra_amount', 'Toll ₹1000 for the trip, I cover the rest', 1000, 'trip'), all('I cover the rest')]]], 'A', 300],
    ['package limits may come after the price', {}, 8500,
      [base, ['That covers 300 km, ₹20/km beyond that. Toll included.', [l('flat_covers_km', '300 km', 300), l('flat_extra_per_km', '₹20/km beyond that', 20, 'km'), l('toll_included', 'Toll included')]]], 'A', 300],
    ['a price taken back and then corrected keeps its package', {}, 8500,
      [pack, ['₹200', [flat(200)]], ['No'], ['₹7700, same package', [flat(7700)]]], 'A', 200],
    ['a comma inside a spoken price does not hide the new price', {}, 8500,
      [base, ['Sorry, eight thousand, nine hundred all inclusive.', [flat(8900, 'eight thousand, nine hundred'), all()]]], 'A', 400],
  ])('%s', async (_, trip, a, steps, quote, saves) => {
    expect(promptFor(await talk(trip, a, steps))).toMatchObject({ kind: 'winner', quote, savesAtLeast: saves, savesAtMost: saves });
  });
});

describe('names no winner while something is open', () => {
  it.each<[string, Partial<Trip>, Step[]]>([
    ['a charge we have no place for', {}, [['₹7800 all inclusive. Driver ₹500 extra for the trip and ₹1000 hill charge extra.', [flat(7800), all(), l('driver_allowance_extra_amount', 'Driver ₹500 extra for the trip', 500, 'trip')]]]],
    ['"ek baar" is not ₹1', {}, [exceptToll, ['पूरी ट्रिप में एक बार देना है']]],
    ['"do you" is not ₹2', {}, [exceptToll, ['Do you have a FASTag for this trip?']]],
    ['"yes, toll extra"', { days: 2 }, [minimum, ['Yes, toll extra.', [l('toll_extra_unstated', 'toll extra')]]]],
    ['the जी in जीएसटी is not a yes', { days: 2 }, [minimum, ['जीएसटी अलग है', [l('gst_extra_unstated', 'जीएसटी अलग है')]]]],
    ['"no toll is included"', {}, [['₹7800. No toll is included in that price. All other charges included.', [flat(7800), l('toll_extra_unstated', 'No toll is included in that price'), all('All other charges included')]]]],
    ['parking left for later', {}, [['₹7800. Parking we will decide at the gate, remaining charges are mine.', [flat(7800), all('Parking we will decide at the gate, remaining charges are mine')], [{ item: 'parking', words: '', answer: 'not_said' }, { item: 'everything_else', words: 'remaining charges are mine', answer: 'included' }]]]],
    ['two tariffs on offer', {}, [['Either ₹18/km, no minimum, or ₹9000 flat. Both all inclusive.', [rate(18), l('no_min_km', 'no minimum'), flat(9000), all()]]]],
    ['"yes, plus 5% GST"', {}, [['₹8200 for the trip', [flat(8200)]], ['Yes, plus 5% GST', [l('agrees_to_total', 'Yes')]]]],
    ['a question about the return is not a charge for it', { type: 'one_way' }, [['₹18/km, minimum zero, all inclusive. Return trip?', [rate(18), l('no_min_km', 'minimum zero'), all(), l('return_not_charged', 'Return trip')], [{ item: 'return_trip', words: 'trip', answer: 'extra' }]]]],
    ['a bare price after the trip changed', {}, [pack, ['₹200', [flat(200)]], ['No'], (t) => editTrip(t, { ...t.trip, distanceKm: 400 }), ['₹7900', [flat(7900)]]]],
  ])('%s', async (_, trip, steps) => {
    expect(promptFor(await talk(trip, 8500, steps)).kind).not.toBe('winner');
  });
});

it('an odd toll waiting for a yes is not wiped out by "I cover the rest"', async () => {
  const t = await talk({}, 8500, [['₹7800, toll ₹20000 for the trip', [flat(7800), l('toll_extra_amount', 'toll ₹20000 for the trip', 20000, 'trip')]], ['I cover the rest.', [all('I cover the rest')]]]);
  expect(promptFor(t).kind).not.toBe('winner');
});
