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

const drop: Partial<Trip> = { type: 'one_way' };
const oneWay: Reply = ['₹18/km, no minimum, one way only, all inclusive', [rate(18), l('no_min_km', 'no minimum'), l('return_not_charged', 'one way only'), all()]];
const pack400: Reply = ['₹7800 for 400 km, ₹20/km beyond that, all inclusive', [flat(7800), l('flat_covers_km', '400 km', 400), l('flat_extra_per_km', '₹20/km beyond that', 20, 'km'), all()]];
const tollLater: Reply = ['₹7800, toll ₹1000 for the trip', [flat(7800), l('toll_extra_amount', 'toll ₹1000 for the trip', 1000, 'trip')]];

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
    ['"for the whole trip" is not made daily by free parking "every day"', { days: 3 }, 8500,
      [['₹7800 all inclusive except driver allowance ₹500', [flat(7800), all('all inclusive except driver allowance'), l('driver_allowance_extra_amount', 'driver allowance ₹500', 500)]], ['For the whole trip. Parking is free every day.', [l('driver_allowance_extra_amount', 'For the whole trip', 500, 'trip'), l('parking_included', 'Parking is free every day')]]], 'B', 200],
    ['"not ₹500 per day" rules the day out', { days: 3 }, 8500,
      [['₹7800. Driver ₹500 for the whole trip, not ₹500 per day. Everything else included.', [flat(7800), l('driver_allowance_extra_amount', 'Driver ₹500 for the whole trip, not ₹500 per day', 500, 'trip'), all('Everything else included')]]], 'B', 200],
    ['a small new price is not the toll we asked about', { distanceKm: 90 }, 2300,
      [['₹2000 all inclusive except toll', [flat(2000), all('all inclusive except toll'), l('toll_extra_unstated', 'except toll')]], ['Actually ₹2500 for the whole trip. Toll included.', [flat(2500, '₹2500 for the whole trip'), l('toll_included', 'Toll included')]]], 'A', 200],
    ['new package limits apply to a price still being corrected', {}, 8500,
      [pack400, ['₹200', [flat(200)]], ['Correction, that only covers 300 km, ₹20/km beyond that.', [l('flat_covers_km', '300 km', 300), l('flat_extra_per_km', '₹20/km beyond that', 20, 'km')]], ['No, ₹7700, same package', [flat(7700)]]], 'A', 200],
    ['"for a one-way drop I bill the empty return too"', drop, 8500,
      [oneWay, ['Correction, for a one-way drop I bill the empty return too. Tolls included.', [l('return_is_charged', 'for a one-way drop I bill the empty return too'), l('toll_included', 'Tolls included')]]], 'A', 4100],
    ['"no further charges" keeps a toll named earlier', {}, 8500, [tollLater, ["That's it, no further charges.", [all('no further charges')]]], 'A', 300],
    ['"nothing extra after that" keeps it too', {}, 8500, [tollLater, ['Nothing extra after that.', [all('Nothing extra after that')]]], 'A', 300],
    ['a new all-in price replaces an earlier toll', {}, 8500,
      [tollLater, ['Parking included. Ab sab mila ke ₹7800 final hai, isse ek rupaya zyada mat dena.', [l('parking_included', 'Parking included'), flat(7800), all('Ab sab mila ke ₹7800 final hai, isse ek rupaya zyada mat dena')]]], 'B', 700],
    ['a spoken price is heard while we ask about the toll', {}, 8500,
      [exceptToll, ['Actually eight thousand, nine hundred and fifty. Toll included.', [flat(8950, 'eight thousand, nine hundred and fifty'), l('toll_included', 'Toll included')]]], 'A', 450],
    ['"par" does not deny a billed return', drop, 8500,
      [oneWay, ['Correction, one way hai par khali wapas ka charge lagega. Toll included.', [l('return_is_charged', 'one way hai par khali wapas ka charge lagega'), l('toll_included', 'Toll included')]]], 'A', 4100],
    ['"can\'t send the car without minimum billing" keeps the minimum', {}, 8500,
      [['₹18/km, minimum 500 km per trip, all inclusive', [rate(18), l('min_km', 'minimum 500 km per trip', 500, 'trip'), all()]], ["I can't send the car without minimum billing. Tolls included.", [l('toll_included', 'Tolls included')]]], 'A', 500],
    ['a charge now included does not come back with its old amount', { days: 3 }, 8500,
      [['₹7800 all inclusive except driver allowance ₹500', [flat(7800), all('all inclusive except driver allowance'), l('driver_allowance_extra_amount', 'driver allowance ₹500', 500)]], ['Correction, driver allowance is included every day.', [l('driver_allowance_included', 'driver allowance is included every day')]]], 'B', 700],
    ['a new all-in price is not the toll we asked about', { distanceKm: 100 }, 2800,
      [['₹2000 all inclusive except toll', [flat(2000), all('all inclusive except toll'), l('toll_extra_unstated', 'except toll')]], ['Actually ₹2500 for the whole trip, all inclusive.', [flat(2500, '₹2500 for the whole trip'), all()]]], 'B', 300],
    ['"no extra charges at all" with a new price drops the old toll', {}, 8500,
      [tollLater, ['Actually, make my final total ₹8300. No extra charges at all.', [flat(8300), all('No extra charges at all')]]], 'B', 200],
    ['a rate said after a flat price replaces it', {}, 8500,
      [['₹9000 flat, sorry, make that ₹18/km, no minimum, all inclusive.', [flat(9000), rate(18), l('no_min_km', 'no minimum'), all()]]], 'B', 2200],
    ['a new total given instead of a yes', {}, 8500,
      [['₹7800 for the trip', [flat(7800)]], ['No, ₹8900 total, everything included.', [l('agrees_to_total', '₹8900 total', 8900, 'trip'), all('everything included')]]], 'A', 400],
    ['a base price and a toll that add up to the total', {}, 8500,
      [['₹7800 for the car, toll ₹1000 for the trip. Final total ₹8800, everything included.', [flat(7800), l('toll_extra_amount', 'toll ₹1000 for the trip', 1000, 'trip'), l('agrees_to_total', 'Final total ₹8800', 8800, 'trip'), all('everything included')]]], 'A', 300],
    ...([
      ['a toll amount that is already inside', 'That includes ₹900 in tolls.', [l('toll_included', 'That includes ₹900 in tolls')]],
      ['an advance', 'The ₹500 booking advance is part of it.', []],
      ['a request for change', 'Please keep ₹100 notes handy for change.', []],
      ['"you won\'t pay anything extra"', "You won't pay anything extra.", [all("You won't pay anything extra")]],
      ['an extra bag', "There's room for an extra bag.", []],
      ['"your parking"', "I'll handle your parking myself.", [l('parking_included', "I'll handle your parking myself")]],
    ] as [string, string, LabelledTerm[]][]).map(([name, text, terms]): [string, Partial<Trip>, number, Step[], QuoteId, number] =>
      [`${name} is not another charge`, {}, 8500, [[`₹7800 all inclusive. ${text}`, [flat(7800), all(), ...terms], [{ item: 'parking', words: "I'll handle your parking myself", answer: 'included' }]]], 'B', 700]),
    ['a later price "instead of" the first', {}, 8500,
      [['₹18/km, no minimum. Sorry, make that ₹9000 flat instead of ₹18/km. All inclusive.', [rate(18), l('no_min_km', 'no minimum'), flat(9000), all('All inclusive')]]], 'A', 500],
    ['restating the car fare keeps the toll', {}, 8500,
      [['₹7800. Toll ₹1000 for the trip, rest included.', [flat(7800), l('toll_extra_amount', 'Toll ₹1000 for the trip', 1000, 'trip'), all('rest included')]], ['₹7800 is only the car fare. No further charges beyond what I mentioned.', [flat(7800), all('No further charges beyond what I mentioned')]]], 'A', 300],
    ['a final price "before toll" keeps the toll', {}, 8500,
      [['₹7000 for the taxi. Toll ₹1000 for the trip. Parking at actuals. Everything else included.', [flat(7000), l('toll_extra_amount', 'Toll ₹1000 for the trip', 1000, 'trip'), l('parking_extra_unstated', 'Parking at actuals'), all('Everything else included')], [{ item: 'parking', words: 'Parking at actuals', answer: 'extra' }]],
        ['Parking included. ₹7800 final, before toll. No other charges.', [l('parking_included', 'Parking included'), flat(7800, '₹7800 final'), all('No other charges')]]], 'A', 300],
    ['a "total fare" already holds the toll', {}, 8500,
      [['Sir ₹7000 gaadi ka. Toll ₹1000 poore trip ka alag.', [flat(7000), l('toll_extra_amount', 'Toll ₹1000 poore trip ka alag', 1000, 'trip')]], ["₹8200 total fare, sir. That's all you pay.", [l('agrees_to_total', '₹8200 total fare', 8200, 'trip')], [{ item: 'everything_else', words: "That's all you pay", answer: 'included' }]]], 'B', 300],
    ['"instead of ₹18/km I will do ₹9000 flat"', {}, 8500,
      [["₹18/km, no minimum. Sorry sir, instead of ₹18/km I'll do ₹9000 flat. All inclusive.", [rate(18), l('no_min_km', 'no minimum'), flat(9000), all('All inclusive')]]], 'A', 500],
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
    ['a toll that is extra does not take the parking amount', {}, [exceptToll, ['Toll extra. Parking ₹200 for the whole trip.', [l('toll_extra_unstated', 'Toll extra'), l('parking_extra_amount', 'Parking ₹200 for the whole trip', 200, 'trip')]]]],
    ['a ₹300 toll is not a 300 km minimum', {}, [['₹18/km all inclusive', [rate(18), all()]], ['Toll 300 for the trip', [l('toll_extra_amount', 'Toll 300 for the trip', 300, 'trip')]]]],
    ['a toll he would not state is not "the rest"', {}, [exceptToll, ["I can't say the toll yet", [l('refuses_to_answer', "I can't say the toll yet")]], ['I cover the rest.', [all('I cover the rest')]]]],
    ['"parking we will decide" takes back "all inclusive"', {}, [base, ['Correction, parking we will decide at the gate. The rest is included.', [l('refuses_to_answer', 'parking we will decide at the gate'), all('The rest is included')]]]],
    ['"इसके अलावा कुछ नहीं मालूम"', {}, [['₹7800, इसके अलावा कुछ नहीं मालूम।', [flat(7800)]]]],
    ['"uske baad kuch nahi sunai diya"', {}, [['₹7800. Uske baad kuch nahi sunai diya, call cut gayi.', [flat(7800)]]]],
    ['a hill charge added later', {}, [base, ['Actually, ₹900 hill charge extra. Toll included.', [l('toll_included', 'Toll included')]]]],
    ['"plus ₹1000 hill charge"', {}, [['₹7800. Driver ₹500 extra for the trip, plus ₹1000 hill charge. Everything else included.', [flat(7800), l('driver_allowance_extra_amount', 'Driver ₹500 extra for the trip', 500, 'trip'), all('Everything else included')]]]],
    ['a hill charge beside every charge we know', {}, [['₹7800. Driver ₹500 extra for the trip and ₹1000 hill charge extra. Toll, parking, GST, state tax and night charge included.', [flat(7800), l('driver_allowance_extra_amount', 'Driver ₹500 extra for the trip', 500, 'trip'), ...(['toll', 'parking', 'gst', 'state_tax', 'night_charge'] as const).map((x) => l(`${x}_included`, 'Toll, parking, GST, state tax and night charge included'))]]]],
    ['a total of one extra is not the fare', {}, [base, ['Total hill charge ₹1000 extra. Toll included.', [l('toll_included', 'Toll included')]]]],
    ['two options, one after the other', {}, [['Two options. ₹18/km with no minimum. Alternatively ₹9000 flat. Both all inclusive.', [rate(18), l('no_min_km', 'no minimum'), flat(9000), all()]]]],
    ['a "not" about parking does not choose between two cars', {}, [['Small car ₹7800 or SUV ₹9200. Parking is not extra. All inclusive.', [flat(7800), flat(9200), l('parking_included', 'Parking is not extra'), all('All inclusive')]]]],
    ['"for all three days" does not mean "all"', { days: 3 }, [['₹7800 for all three days', [flat(7800)], [{ item: 'everything_else', words: 'for all three days', answer: 'included' }]]]],
    ['"return charge?" is a question', drop, [['₹18/km, minimum zero, all inclusive. Return charge?', [rate(18), l('no_min_km', 'minimum zero'), all(), l('return_not_charged', 'Return charge')], [{ item: 'return_trip', words: 'Return charge', answer: 'extra' }]]]],
    ['"without minimum billing" says nothing about how many km', {}, [["₹18/km, all inclusive. I can't do this without minimum billing.", [rate(18), all()]]]],
    ['"toll extra after 10 pm" is not a ₹10 toll', {}, [['₹7800. Toll extra on this trip after 10 pm. Everything else included.', [flat(7800), l('toll_extra_unstated', 'Toll extra on this trip after 10 pm'), all('Everything else included')]]]],
    ['a 12 hour trip is not ₹12 parking', {}, [['₹7800 all inclusive except parking. Parking is extra for this 12 hour trip.', [flat(7800), all('all inclusive except parking'), l('parking_extra_unstated', 'Parking is extra for this 12 hour trip')]]]],
    ['"dus baje" is not a ₹10 toll', {}, [exceptToll, ['Trip dus baje shuru hogi.']]],
    ['a hill fee of the same amount as the driver allowance', {}, [['₹7800 all inclusive. Driver ₹500 extra for the trip, plus ₹500 hill fee.', [flat(7800), all(), l('driver_allowance_extra_amount', 'Driver ₹500 extra for the trip', 500, 'trip')]]]],
    ['a hill fee is not forgotten on the next turn', {}, [['₹7800. Hill fee ₹1000 extra. Everything else included.', [flat(7800), all('Everything else included')]], ['Haan, everything else is included.', [all('everything else is included')]]]],
    ['nor when every other charge is named', {}, [['₹7800. Hill fee ₹1000 extra.', [flat(7800)]], ['Toll, parking, GST, state tax, night charge and driver allowance included.', (['toll', 'parking', 'gst', 'state_tax', 'night_charge', 'driver_allowance'] as const).map((x) => l(`${x}_included`, 'Toll, parking, GST, state tax, night charge and driver allowance included'))]]],
    ['"no discount" does not waive a hill fee', {}, [['₹7800 all inclusive. No discount on the ₹1000 hill fee payable separately.', [flat(7800), all()]]]],
    ['a hill fee "for the last 50 km"', {}, [['₹7800 for the car. ₹1000 hill fee payable separately for the last 50 km. Everything else included.', [flat(7800), all('Everything else included')]]]],
    ['"AC will be another ₹1000"', {}, [['₹7800. AC will be another ₹1000 for this trip. Everything else included.', [flat(7800), all('Everything else included')]]]],
    ['"AC ka ₹1000 aur hai"', {}, [['₹7800 for the trip. AC ka ₹1000 aur hai. Baaki sab included.', [flat(7800), all('Baaki sab included')]]]],
    ['a hill fee in the same breath as an included toll', {}, [['₹7800 for the trip. Toll included with ₹1000 hill fee payable separately. Everything else included.', [flat(7800), l('toll_included', 'Toll included'), all('Everything else included')]]]],
    ['"I won\'t pay the extra toll, you pay it"', {}, [["₹7800. I won't pay the extra toll, you pay it. Everything else included.", [flat(7800), l('toll_extra_unstated', "I won't pay the extra toll, you pay it"), all('Everything else included')]]]],
    ['a room number is not a toll', {}, [exceptToll, ['The trip starts at 10 am, call room 305.']]],
    ['"return charge for the empty leg?" is a question', drop, [['₹18/km, minimum zero, all inclusive. Return charge for the empty leg?', [rate(18), l('no_min_km', 'minimum zero'), all(), l('return_not_charged', 'Return charge')], [{ item: 'return_trip', words: 'Return charge', answer: 'extra' }]]]],
    ['a hill fee paid in cash', {}, [['Sir ₹7800. Hill entry fee ₹1000 cash dena padega gate pe. Baaki sab included.', [flat(7800), all('Baaki sab included')]]]],
  ])('%s', async (_, trip, steps) => {
    expect(promptFor(await talk(trip, 8500, steps)).kind).not.toBe('winner');
  });
});

it('an odd toll waiting for a yes is not wiped out by "I cover the rest"', async () => {
  const t = await talk({}, 8500, [['₹7800, toll ₹20000 for the trip', [flat(7800), l('toll_extra_amount', 'toll ₹20000 for the trip', 20000, 'trip')]], ['I cover the rest.', [all('I cover the rest')]]]);
  expect(promptFor(t).kind).not.toBe('winner');
});

describe('model mistakes that must not reach the fare', () => {
  it('"900" is not a quote from "₹8900"', async () => {
    expect(promptFor(await talk({}, 8500, [['₹8900 all inclusive', [flat(900), all()]]]))).not.toMatchObject({ kind: 'winner', quote: 'B' });
  });

  it('"now billed" is not a quote from "not billed"', async () => {
    const t = await talk(drop, 8500, [['₹18/km. The return drive is not billed. No minimum, all inclusive.', [rate(18), l('return_is_charged', 'The return drive is now billed'), l('no_min_km', 'No minimum'), all()]]]);
    expect(promptFor(t)).not.toMatchObject({ kind: 'winner', quote: 'A' });
  });

  it('a wrong sum does not hide the driver allowance', async () => {
    const text = 'Twenty thousand five hundred plus driver bata, that’s five hundred thirty five. Everything else is in the price.';
    const t = await talk({}, 21100, [[text, [flat(20535, 'Twenty thousand five hundred plus driver bata, that’s five hundred thirty five'), all('Everything else is in the price')]]]);
    expect(t.quotes.B.driverAllowance).not.toMatchObject({ value: { kind: 'included' } });
  });
});

it('adds a new car fare to the toll named earlier, and does not take it for the total', async () => {
  const t = await talk({}, 8500, [
    ['₹7000 for the cab. Toll ₹1200 for the whole trip.', [flat(7000), l('toll_extra_amount', 'Toll ₹1200 for the whole trip', 1200, 'trip')]],
    ['Correction, ₹8000 is just the car fare.', [flat(8000, '₹8000 is just the car fare')]],
  ]);
  expect(promptFor(t)).toMatchObject({ kind: 'winner', quote: 'A', savesAtLeast: 700, savesAtMost: null });
});

describe('an extra we have no field for', () => {
  const hill: Reply = ['₹7800. Hill fee ₹1000 extra. Everything else included.', [flat(7800), all('Everything else included')]];

  it('is settled by a new all-in price', async () => {
    expect(promptFor(await talk({}, 8500, [hill, ['₹8300 all inclusive', [flat(8300), all()]]]))).toMatchObject({ kind: 'winner', quote: 'B', savesAtLeast: 200 });
  });

  it('never lets that quote win, however many charges are settled', async () => {
    const named = (['driver_allowance', 'toll', 'parking', 'state_tax', 'night_charge'] as const).map((x) => l(`${x}_included`, 'Driver allowance, toll, parking, state tax and night charge included'));
    const t = await talk({}, 8500, [
      ['₹7000 for the cab. ₹2000 hill fee extra.', [flat(7000)]],
      ['Driver allowance, toll, parking, state tax and night charge included', named],
      ['GST ₹500 for the whole trip. That ₹2000 for the hills still applies.', [l('gst_extra_amount', 'GST ₹500 for the whole trip', 500, 'trip')]],
    ]);
    expect(t.open.B).toBe(true);
    expect(promptFor(t).kind).not.toBe('winner');
  });

  it('can still lose on what is already known', async () => {
    expect(promptFor(await talk({}, 8500, [['₹9200 for the car, ₹1000 hill fee extra.', [flat(9200)]]]))).toMatchObject({ kind: 'winner', quote: 'A' });
  });

  it('is settled when he waives it and names a final price', async () => {
    const t = await talk({}, 8500, [hill, ['No, I waive the hill fee. ₹7800 final. No other charges.', [flat(7800), all('No other charges')]]]);
    expect(promptFor(t)).toMatchObject({ kind: 'winner', quote: 'B', savesAtLeast: 700 });
  });

  it('is settled by a final total that includes it', async () => {
    const t = await talk({}, 8500, [hill, ['No, ₹8200 final total, hill fee included. No other charges.', [flat(8200), l('agrees_to_total', '₹8200 final total', 8200, 'trip'), all('No other charges')]]]);
    expect(promptFor(t)).toMatchObject({ kind: 'winner', quote: 'B', savesAtLeast: 300 });
  });

  it('is settled by a final total given when we ask what is extra', async () => {
    const t = await talk({}, 8500, [
      ['Saat hazaar, pahadi ka teen sau alag, baaki sab included', [flat(7000, 'Saat hazaar'), all('baaki sab included')]],
      ['Haan baaki sab included hai', [all('baaki sab included hai')]],
      ['Total aath hazaar final, aur kuch nahi', [flat(8000, 'Total aath hazaar final')]],
    ]);
    expect(promptFor(t)).toMatchObject({ kind: 'winner', quote: 'B', savesAtLeast: 500 });
  });

  it.each([
    ['₹7800 final without the hill fee, sir.', '₹7800 final without the hill fee'],
    ['Haan ₹7800 final, bas pahadi wala chhod ke.', '₹7800 final'],
    ['₹7800 final, hill fee gate pe dena.', '₹7800 final'],
    ['Total ₹7800 sir, hill fee aapka.', 'Total ₹7800'],
    ['₹7800 final, hill fee alag.', '₹7800 final'],
  ])('is not settled by "%s"', async (text, words) => {
    for (const label of ['flat_price', 'agrees_to_total'] as const) {
      const t = await talk({}, 8500, [hill, [text, [l(label, words, 7800, 'trip')]]]);
      expect(promptFor(t), label).not.toMatchObject({ kind: 'winner', quote: 'B' });
    }
  });

  it.each([
    ['Nahi, ₹8200 final, iske alawa kuch nahi.', '₹8200 final'],
    ['₹8200 total, toll parking hill sab mila ke.', '₹8200 total'],
    ['Aapka kul kiraya ₹8200 hoga, aur kuch nahi dena.', 'Aapka kul kiraya ₹8200 hoga'],
  ])('is settled by "%s"', async (text, words) => {
    for (const label of ['flat_price', 'agrees_to_total'] as const) {
      expect(promptFor(await talk({}, 8500, [hill, [text, [l(label, words, 8200, 'trip')]]])), label).toMatchObject({ kind: 'winner', quote: 'B', savesAtLeast: 300 });
    }
  });

  it('is settled when the driver gives the total himself', async () => {
    expect(promptFor(await talk({}, 8500, [hill, ['Nahi, total ₹8800', [flat(8800)]]]))).toMatchObject({ kind: 'winner', quote: 'A', savesAtLeast: 300 });
  });
});

it.each(['Included in the fare', 'It’s included for the whole trip', 'सिर्फ वही पैकेज में शामिल है', 'extra nahi hai'])('"%s" about one charge does not hide the others', async (words) => {
  const t = await talk({}, 8500, [['₹7800', [flat(7800)]], (t) => ({ ...t, asked: [{ quote: 'B', question: 'confirm_total' }, { quote: 'B', question: 'what_extra' }] })]);
  const about = openQuestion(t);
  expect(about).toMatchObject({ kind: 'ask', quote: 'B', question: 'driverAllowance' });
  const answer = await understand({ quote: 'B', text: words, question: about }, { label: async () => [all(words)], lookAgain: async () => [] });
  expect(promptFor(takeTurn(t, 'B', { turnId: 'x', text: words }, answer, about))).not.toMatchObject({ kind: 'winner', quote: 'B' });
});
