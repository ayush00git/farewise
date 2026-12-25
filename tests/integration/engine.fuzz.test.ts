import { expect, it } from 'vitest';
import type { Asked, Charge, QuoteId, QuoteTerms, Term, Trip } from '@/contract';
import { counterOffer, decide, emptyTerms, priceRange } from '@/engine';

/**
 * Plays thousands of random, half-known quotes. Every way of filling the gaps is priced with a
 * deliberately naive calculator, written separately from the engine, and must agree with it.
 */
const CHARGES = ['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'] as const;
const evidence = { turnId: 't', text: 'x' };

function rng(seed: number) {
  let s = seed;
  const next = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  return { int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)), chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]! };
}
type Rng = ReturnType<typeof rng>;
const known = <T>(value: T): Term<T> => ({ status: 'known', value, evidence });

function quote(r: Rng): QuoteTerms {
  const q = emptyTerms();
  // Some drivers are clear about everything, others leave most of it open.
  const gap = r.pick([0, 0.05, 0.3]);
  q.pricing = r.chance(0.6)
    ? known({ kind: 'per_km', rate: r.int(8, 30) })
    : known({ kind: 'flat', amount: r.int(20, 160) * 100, ...(r.chance(0.3) && { includedKm: r.int(1, 8) * 100 }), ...(r.chance(0.3) && { extraPerKm: r.int(8, 25) }) });
  if (!r.chance(gap)) q.minKm = known({ km: r.pick([0, 200, 250, 300, 500]), per: r.pick(['day', 'trip'] as const) });
  if (!r.chance(gap)) q.returnBilled = known(r.chance(0.5));
  for (const f of CHARGES) {
    if (r.chance(gap)) continue;
    if (r.chance(0.05)) q[f] = { status: 'refused', evidence };
    else q[f] = known<Charge>(r.pick<Charge>([{ kind: 'included' }, { kind: 'included' }, { kind: 'included' }, ...(r.chance(gap) ? [{ kind: 'extra_unstated' } as const] : []), { kind: 'amount', amount: r.int(1, 12) * 50, per: r.pick(['trip', 'day', 'night', 'unclear'] as const) }]));
  }
  return q;
}

/** Fills every gap with one possible truth and adds up the bill the slow way. */
function possibleBill(r: Rng, trip: Trip, q: QuoteTerms): number {
  if (q.confirmedTotal.status === 'known') return q.confirmedTotal.value;
  if (q.pricing.status !== 'known') throw new Error('unpriced');
  const p = q.pricing.value;
  let km = trip.distanceKm;
  let bill: number;
  if (p.kind === 'flat') {
    bill = p.amount;
    const cap = p.includedKm ?? (p.extraPerKm !== undefined ? r.int(0, 10) * 100 : Infinity);
    if (km > cap) bill += (km - cap) * (p.extraPerKm ?? r.int(0, 30));
  } else {
    const back = q.returnBilled.status === 'known' ? q.returnBilled.value : r.chance(0.5);
    if (trip.type === 'one_way' && back) km *= 2;
    const min = q.minKm.status === 'known' ? q.minKm.value : { km: r.pick([0, 0, 250, 300, 2000]), per: r.pick(['day', 'trip'] as const) };
    km = Math.max(km, min.per === 'day' ? min.km * trip.days : min.km);
    bill = km * p.rate;
  }
  for (const f of CHARGES) {
    const c = q[f];
    if (c.status !== 'known' || c.value.kind === 'extra_unstated') {
      bill += r.pick([0, 0, 1, 300, 5000, 90000]);
      continue;
    }
    if (c.value.kind === 'included') continue;
    const per = c.value.per === 'unclear' ? r.pick(['trip', 'day', 'night'] as const) : c.value.per;
    bill += c.value.amount * { trip: 1, day: trip.days, night: trip.nights, km }[per];
  }
  return bill;
}

it('never names a winner that any possible bill could overturn', () => {
  const r = rng(20261225);
  const seen: Record<string, number> = {};
  for (let i = 0; i < 6000; i++) {
    const days = r.int(1, 4);
    const trip: Trip = { distanceKm: r.int(8, 90) * 10, type: r.pick(['one_way', 'round_trip'] as const), days, nights: r.int(0, days) };
    const q: Record<QuoteId, QuoteTerms> = { A: quote(r), B: quote(r) };
    const d = decide(trip, q.A, q.B, []);
    seen[d.kind] = (seen[d.kind] ?? 0) + 1;
    const ranges = { A: priceRange(trip, q.A), B: priceRange(trip, q.B) };
    for (let j = 0; j < 12; j++) {
      const bill = { A: possibleBill(r, trip, q.A), B: possibleBill(r, trip, q.B) };
      const context = JSON.stringify({ trip, q, bill, d });
      for (const id of ['A', 'B'] as const) {
        expect(bill[id], context).toBeGreaterThanOrEqual(ranges[id].low);
        if (ranges[id].high !== null) expect(bill[id], context).toBeLessThanOrEqual(ranges[id].high!);
      }
      if (d.kind === 'winner') {
        const loser = d.quote === 'A' ? 'B' : 'A';
        const saved = bill[loser] - bill[d.quote];
        expect(saved, context).toBeGreaterThanOrEqual(d.savesAtLeast);
        expect(d.savesAtLeast, context).toBeGreaterThan(0);
        if (d.savesAtMost !== null) expect(saved, context).toBeLessThanOrEqual(d.savesAtMost);
      }
      if (d.kind === 'tie') expect(bill.A, context).toBe(bill.B);
    }
    const offer = counterOffer(trip, q.A, q.B);
    if (offer) expect(offer.targetTotal).toBeLessThan(offer.rivalTotal);
  }
  expect(seen.winner).toBeGreaterThan(300);
  expect(seen.ask).toBeGreaterThan(300);
});

it('always stops asking, and allows one follow-up per question at most', () => {
  const r = rng(7);
  for (let i = 0; i < 1500; i++) {
    const days = r.int(1, 4);
    const trip: Trip = { distanceKm: r.int(8, 90) * 10, type: r.pick(['one_way', 'round_trip'] as const), days, nights: days - 1 };
    const a = quote(r);
    const b = quote(r);
    const asked: Asked = [];
    for (;;) {
      const d = decide(trip, a, b, asked);
      if (d.kind !== 'ask') break;
      // "Is parking extra?" may be followed once by "is that per day or for the trip?".
      const before = asked.filter((x) => x.quote === d.quote && x.question === d.question).length;
      expect(before, JSON.stringify({ trip, a, b, d })).toBeLessThan(d.amount === undefined ? 1 : 2);
      asked.push({ quote: d.quote, question: d.question });
      expect(asked.length).toBeLessThan(25);
    }
  }
});
