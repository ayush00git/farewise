import type {
  Asked, Charge, Decide, Decision, Field, MakeCounterOffer, Question,
  QuestionId, QuoteId, QuoteTerms, Range, Skipped, Trip,
} from '../contract';
import { estimate, paise, priceRange, units, type Estimate } from './prices';

export { applyPatch, emptyTerms } from './terms';
export { priceRange };

interface Side extends Estimate {
  id: QuoteId;
  terms: QuoteTerms;
}

function exact(r: Range) {
  return r.high === r.low;
}

function cheaper(a: Range, b: Range): boolean {
  return a.high !== null && a.high < b.low;
}

function settles(a: Range, b: Range): boolean {
  return cheaper(a, b) || cheaper(b, a) || (exact(a) && exact(b));
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });

function verdict(winner: Side, other: Side): Decision {
  const ceiling = winner.range.high!;
  const reason = 'Quote ' + other.id + ' costs at least ' + inr.format(other.range.low) +
    '. Quote ' + winner.id + ' costs at most ' + inr.format(ceiling) + '.';
  const skipped: Skipped[] = [];
  for (const side of [winner, other]) {
    for (const field of side.open) skipped.push({ field, quote: side.id, reason });
  }
  return {
    kind: 'winner',
    quote: winner.id,
    savesAtLeast: (paise(other.range.low) - paise(ceiling)) / 100,
    savesAtMost: other.range.high === null ? null :
      (paise(other.range.high) - paise(winner.range.low)) / 100,
    skipped,
  };
}

function charge(terms: QuoteTerms, field: Field): Charge | undefined {
  if (field === 'pricing' || field === 'minKm' || field === 'returnBilled' ||
      field === 'confirmedTotal') return;
  const term = terms[field];
  return term.status === 'known' ? term.value : undefined;
}

// Only enumerate choices with a defined set of alternatives. Do not assign
// probabilities to unbounded fees or treat a made-up maximum as a fact.
function alternatives(trip: Trip, terms: QuoteTerms, field: Field): Range[] {
  const evidence = { turnId: '', text: '' };
  if (field === 'returnBilled') {
    return [false, true].map(value => priceRange(trip, {
      ...terms, returnBilled: { status: 'known', value, evidence },
    }));
  }
  const value = charge(terms, field);
  if (value?.kind !== 'amount' || value.per !== 'unclear') return [];
  return units.map(per => priceRange(trip, {
    ...terms, [field]: { status: 'known', value: { ...value, per }, evidence },
  }));
}

interface Candidate {
  ask: Question;
  decisive: number;
  swing: number;
  priority: number;
}

function questions(trip: Trip, side: Side, rival: Side, asked: Asked): Candidate[] {
  const { terms, id, open, range } = side;
  const wasAsked = (q: QuestionId) => asked.some(x => x.quote === id && x.question === q);
  const available = open.filter(field => {
    if (terms[field].status === 'refused') return false;
    if (!wasAsked(field)) return true;
    // A reply to "how much?" may give only the amount. Allow one distinct
    // follow-up about the unit, without looping if that too goes unanswered.
    const value = charge(terms, field);
    return value?.kind === 'amount' && value.per === 'unclear' &&
      asked.filter(item => item.quote === id && item.question === field).length === 1;
  });
  if (available.length === 0) return [];
  const base = { kind: 'ask', quote: id, distanceKm: trip.distanceKm } as const;
  const candidates: Candidate[] = [];
  const last = asked.at(-1);
  const unidentified = available.filter(field => !charge(terms, field) && field !== 'pricing'
    && field !== 'returnBilled');

  // A proposed total is a question, never a bound. Resolve named extras,
  // the return leg and incomplete packages before offering a bundled check.
  if (unidentified.length === open.length && unidentified.length >= 2 &&
      terms.confirmedTotal.status === 'unknown' && !wasAsked('confirm_total')) {
    candidates.push({
      ask: { ...base, question: 'confirm_total', proposedTotal: range.low,
        why: 'One all-inclusive total would settle several open charges.' },
      decisive: 0, swing: 0, priority: 3,
    });
  }
  if (last?.quote === id && last.question === 'confirm_total' && !wasAsked('what_extra') &&
      unidentified.length === available.length && !open.some(field => terms[field].status === 'refused')) {
    candidates.push({
      ask: { ...base, question: 'what_extra', why: 'The proposed total was not confirmed.' },
      decisive: 0, swing: 0, priority: 6,
    });
  }

  for (const field of available) {
    const options = alternatives(trip, terms, field);
    const decisive = options.filter(option => settles(option, rival.range)).length;
    const lows = options.map(option => option.low);
    const swing = lows.length ? Math.max(...lows) - Math.min(...lows) : 0;
    const extra = charge(terms, field);
    let why = 'This cost is still open and could affect the comparison.';
    if (field === 'returnBilled') why = 'Charging the empty return can change the distance billed.';
    if (field === 'minKm') why = 'The operator may charge for more than the planned distance.';
    if (field === 'pricing') why = 'The package distance or excess kilometre rate is missing.';
    if (extra?.kind === 'amount') why = 'The same amount can be charged once or repeatedly.';
    if (extra?.kind === 'extra_unstated') why = 'The driver named an extra charge without a price.';
    candidates.push({
      ask: { ...base, question: field, why,
        ...(extra?.kind === 'amount' ? { amount: extra.amount } : {}) },
      decisive, swing,
      priority: field === 'pricing' ? 5 : extra || field === 'returnBilled' ? 4 : 1,
    });
  }
  return candidates;
}

export const decide: Decide = (trip, a, b, asked) => {
  const left: Side = { id: 'A', terms: a, ...estimate(trip, a) };
  const right: Side = { id: 'B', terms: b, ...estimate(trip, b) };
  for (const side of [left, right]) {
    if (side.terms.pricing.status === 'unknown' && side.terms.confirmedTotal.status !== 'known' &&
        !asked.some(x => x.quote === side.id && x.question === 'pricing')) {
      return { kind: 'need_price', quote: side.id };
    }
  }
  const x = left.range;
  const y = right.range;
  if (cheaper(x, y)) return verdict(left, right);
  if (cheaper(y, x)) return verdict(right, left);
  if (exact(x) && exact(y)) return { kind: 'tie' };

  const conditional: Decision = { kind: 'conditional', a: x, b: y };
  if (exact(x) && y.low < x.low) conditional.threshold = { quote: 'B', below: x.low };
  if (exact(y) && x.low < y.low) conditional.threshold = { quote: 'A', below: y.low };
  if ([left, right].some(side => side.terms.pricing.status !== 'known' &&
      side.terms.confirmedTotal.status !== 'known')) return conditional;

  const candidates = [
    ...questions(trip, left, right, asked),
    ...questions(trip, right, left, asked),
  ];
  candidates.sort((p, q) => q.decisive - p.decisive || q.swing - p.swing || q.priority - p.priority);
  return candidates[0]?.ask ?? conditional;
};

// Offer the next lower round figure only when the rival's total is exact.
// This is a proposed negotiation target, never evidence or a promised discount.
export const counterOffer: MakeCounterOffer = (trip, a, b) => {
  const x = priceRange(trip, a);
  const y = priceRange(trip, b);
  const quote = cheaper(x, y) ? 'B' : cheaper(y, x) ? 'A' : null;
  if (!quote || [a, b].some(t => t.pricing.status !== 'known' && t.confirmedTotal.status !== 'known')) {
    return null;
  }
  const rival = quote === 'A' ? y : x;
  if (!exact(rival)) return null;
  const step = rival.low >= 1000 ? 100 : 1;
  const targetTotal = (Math.ceil(rival.low / step) - 1) * step;
  if (targetTotal <= 0) return null;
  return { kind: 'counter', quote, targetTotal, rivalTotal: rival.low };
};
