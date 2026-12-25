import { describe, expect, it } from 'vitest';
import type { Charge, Field, Pricing, QuoteTerms, Term, Trip } from '../../src/contract';
import { applyPatch, counterOffer, decide, emptyTerms, priceRange } from '../../src/engine';

const trip: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };
const round: Trip = { distanceKm: 450, type: 'round_trip', days: 2, nights: 1 };
const evidence = { turnId: '1', text: 'driver quote' };
const known = <T>(value: T): Term<T> => ({ status: 'known', value, evidence });
const unknown = { status: 'unknown' } as const;
const refused = { status: 'refused', evidence } as const;
const included = known<Charge>({ kind: 'included' });
const fee = (amount: number, per: Extract<Charge, {kind: 'amount'}>['per']) =>
  known<Charge>({ kind: 'amount', amount, per });
const all = {
  driverAllowance: included, tolls: included, parking: included,
  stateTax: included, nightCharge: included, gst: included,
};
const flat = (amount: number): QuoteTerms => ({
  ...emptyTerms(), ...all, pricing: known<Pricing>({ kind: 'flat', amount }),
});
const metered = (rate: number): QuoteTerms => ({
  ...emptyTerms(), ...all, pricing: known<Pricing>({ kind: 'per_km', rate }),
  minKm: known({ km: 0, per: 'trip' }),
});
const a = flat(8500);
const b = metered(18);

describe('350 km drop, ₹8,500 versus ₹18/km', () => {
  it('asks about the empty return and honours either answer', () => {
    expect(priceRange(trip, b)).toEqual({ low: 6300, high: 12600 });
    expect(decide(trip, a, b, [])).toMatchObject({ kind: 'ask', quote: 'B', question: 'returnBilled' });
    for (const [value, winner, difference] of [[false, 'B', 2200], [true, 'A', 4100]] as const) {
      const next = applyPatch(b, [{ field: 'returnBilled', value, evidenceText: 'return' }], evidence);
      expect(decide(trip, a, next, [])).toEqual({
        kind: 'winner', quote: winner, savesAtLeast: difference, savesAtMost: difference, skipped: [],
      });
    }
  });

  it('proves the outcome despite three unbounded extras, with evidence for skipping each', () => {
    const other = { ...b, returnBilled: known(true), driverAllowance: unknown, tolls: unknown, parking: unknown };
    const result = decide(trip, a, other, []);
    expect(result).toMatchObject({ kind: 'winner', quote: 'A', savesAtLeast: 4100, savesAtMost: null });
    if (result.kind !== 'winner') throw Error('Missing proof');
    expect(result.skipped.map(x => x.field).sort()).toEqual(['driverAllowance', 'parking', 'tolls']);
    for (const skip of result.skipped) {
      expect(skip.quote).toBe('B');
      expect(skip.reason).toContain('12,600');
      expect(skip.reason).toContain('8,500');
    }
  });

  it('prefers the decisive branch even with a minimum and all fees still open', () => {
    const bare = { ...emptyTerms(), pricing: b.pricing };
    expect(decide(trip, a, bare, [])).toMatchObject({ question: 'returnBilled' });
    expect(decide(trip, a, { ...bare, returnBilled: known(true) }, [])).toMatchObject({
      kind: 'winner', quote: 'A', savesAtLeast: 4100, savesAtMost: null,
    });
    expect(decide(trip, a, { ...bare, returnBilled: known(false) }, [])).toMatchObject({
      question: 'confirm_total', proposedTotal: 6300,
    });
  });
});

describe('range maths', () => {
  it('uses the pooled minimum after the return rule and never doubles a round trip', () => {
    const q = { ...b, minKm: known({ km: 300, per: 'day' } as const) };
    expect(priceRange({ ...trip, days: 2 }, q)).toEqual({ low: 10800, high: 12600 });
    expect(priceRange(round, { ...q, returnBilled: known(true) })).toEqual({ low: 10800, high: 10800 });
    expect(priceRange({ ...trip, days: 3 }, q)).toEqual({ low: 16200, high: 16200 });
    expect(priceRange(round, { ...b, minKm: unknown })).toEqual({ low: 8100, high: null });
  });

  it('ignores per-km terms for packages and only charges for excess distance', () => {
    const q = { ...flat(5000), returnBilled: known(true), minKm: known({ km: 900, per: 'trip' } as const) };
    expect(priceRange(trip, q)).toEqual({ low: 5000, high: 5000 });
    const capped = { ...q, pricing: known<Pricing>({ kind: 'flat', amount: 5000, includedKm: 350 }) };
    expect(priceRange(trip, capped)).toEqual({ low: 5000, high: 5000 });
    expect(priceRange(round, capped)).toEqual({ low: 5000, high: null });
    expect(decide(round, a, capped, [])).toMatchObject({ question: 'pricing' });
    const priced = { ...q, pricing: known<Pricing>({ kind: 'flat', amount: 5000, includedKm: 300, extraPerKm: 12.5 }) };
    expect(priceRange(trip, priced)).toEqual({ low: 5625, high: 5625 });
  });

  it('adds charges on their own units, using billable km for per-km fees', () => {
    const q = { ...b, driverAllowance: fee(400, 'day'), nightCharge: fee(200, 'night'),
      gst: fee(30, 'trip'), stateTax: fee(1, 'km') };
    expect(priceRange(trip, q)).toEqual({ low: 7080, high: 13730 });
    expect(priceRange(round, q)).toEqual({ low: 9580, high: 9580 });
  });

  it('keeps unknown, refused and explicitly unpriced fees unbounded', () => {
    for (const tolls of [unknown, refused, known<Charge>({ kind: 'extra_unstated' })]) {
      expect(priceRange(trip, { ...a, tolls })).toEqual({ low: 8500, high: null });
    }
    expect(priceRange(trip, emptyTerms())).toEqual({ low: 0, high: null });
  });

  it('covers every supported unit until the driver specifies one', () => {
    const q = { ...flat(7200), driverAllowance: fee(500, 'unclear') };
    expect(priceRange(round, q)).toEqual({ low: 7700, high: 232200 });
    expect(decide(round, flat(8000), q, [])).toMatchObject({ question: 'driverAllowance', amount: 500 });
    expect(decide(round, flat(8000), { ...q, driverAllowance: fee(500, 'trip') }, []))
      .toMatchObject({ kind: 'winner', quote: 'B', savesAtLeast: 300 });
    expect(decide(round, flat(8000), { ...q, driverAllowance: fee(500, 'day') }, []))
      .toMatchObject({ kind: 'winner', quote: 'A', savesAtLeast: 200 });
  });

  it('keeps paise exact and rounds fractional km once per line', () => {
    expect(priceRange({ ...round, distanceKm: 2.5 }, metered(10.01))).toEqual({ low: 25.03, high: 25.03 });
    expect(decide(trip, flat(8000.1), flat(8000.11), [])).toMatchObject({ savesAtLeast: 0.01 });
    expect(decide(trip, { ...flat(1.1), tolls: fee(0.2, 'trip') }, flat(1.3), [])).toEqual({ kind: 'tie' });
  });

  it.each([NaN, Infinity, -1, 1.001, Number.MAX_SAFE_INTEGER])('rejects invalid money %s', n => {
    expect(() => priceRange(trip, flat(n))).toThrow(RangeError);
  });

  it('does not compute a fare for invalid trips', () => {
    for (const change of [{ days: 0 }, { nights: -1 }, { distanceKm: NaN }, { distanceKm: 0 }]) {
      expect(() => priceRange({ ...trip, ...change }, a)).toThrow(RangeError);
    }
  });
});

describe('package corrections', () => {
  const original: Pricing = { kind: 'flat', amount: 7800, includedKm: 300, extraPerKm: 20 };
  const previous = { ...flat(7800), pricing: known<Pricing>(original) };
  const correction = { turnId: '2', text: 'Package price is 7700' };
  const update = (terms: QuoteTerms, value: Pricing) =>
    applyPatch(terms, [{ field: 'pricing', value, evidenceText: correction.text }], correction);

  it('keeps the 300 km cap and ₹20/km when ₹7,800 is corrected to ₹7,700', () => {
    const next = update({ ...previous, confirmedTotal: known(8800) }, { kind: 'flat', amount: 7700 });
    expect(next.pricing).toEqual({ status: 'known', value: { ...original, amount: 7700 }, evidence: correction });
    expect(next.confirmedTotal).toEqual(unknown);
    expect(priceRange(trip, next)).toEqual({ low: 8700, high: 8700 });
    expect(decide(trip, a, next, [])).toMatchObject({ kind: 'winner', quote: 'A', savesAtLeast: 200 });
    expect(priceRange(trip, previous)).toEqual({ low: 8800, high: 8800 });
  });

  it.each<Pricing>([
    { kind: 'flat', amount: 7700, includedKm: 250 },
    { kind: 'flat', amount: 7700, extraPerKm: 25 },
    { kind: 'flat', amount: 7700, includedKm: 0 },
    { kind: 'flat', amount: 7700, extraPerKm: 0 },
    { kind: 'flat', amount: 7700, includedKm: 325, extraPerKm: 12 },
  ])('takes a replacement package as stated: %j', value => {
    expect(update(previous, value).pricing).toStrictEqual({ status: 'known', value, evidence: correction });
  });

  it('does not carry package terms across either tariff change', () => {
    const perKm: Pricing = { kind: 'per_km', rate: 16 };
    const fixed: Pricing = { kind: 'flat', amount: 7700 };
    const meteredQuote = update(previous, perKm);
    expect(meteredQuote.pricing).toStrictEqual({ status: 'known', value: perKm, evidence: correction });
    expect(update(meteredQuote, fixed).pricing).toStrictEqual({ status: 'known', value: fixed, evidence: correction });
  });

  it('compares the merged package before invalidating an unchanged confirmed total', () => {
    const next = update({ ...previous, confirmedTotal: known(8800) }, { kind: 'flat', amount: 7800 });
    expect(next.confirmedTotal).toEqual(known(8800));
  });

  it('never restores package terms after an explicit clear in the same turn', () => {
    const next = applyPatch(previous, [
      { field: 'pricing', clear: true, evidenceText: 'cancel' },
      { field: 'pricing', value: { kind: 'flat', amount: 7700 }, evidenceText: correction.text },
    ], correction);
    expect(priceRange(trip, next)).toEqual({ low: 7700, high: 7700 });
  });
});

describe('patches and evidence', () => {
  it('uses the final correction, preserves exact clause timing, leaves the original untouched', () => {
    const source = { ...evidence, text: '18 nahi 16/km', start: 0, end: 2.2 };
    const original = emptyTerms();
    const q = applyPatch(original, [
      { field: 'pricing', value: { kind: 'per_km', rate: 18 }, evidenceText: '18' },
      { field: 'pricing', value: { kind: 'per_km', rate: 16 }, evidenceText: '16/km', start: 1, end: 2 },
    ], source);
    expect(q.pricing).toEqual({ status: 'known', value: { kind: 'per_km', rate: 16 },
      evidence: { turnId: '1', text: '16/km', start: 1, end: 2 } });
    expect(original).toEqual(emptyTerms());
  });
  it('invalidates stale commitments on corrections but honours a fresh total in the same turn', () => {
    const fixed = { ...b, confirmedTotal: known(6500) };
    expect(priceRange(trip, fixed)).toEqual({ low: 6500, high: 6500 });
    const change = { field: 'tolls', value: { kind: 'extra_unstated' }, evidenceText: 'toll extra' } as const;
    expect(applyPatch(fixed, [change], evidence).confirmedTotal.status).toBe('unknown');
    const next = applyPatch(fixed, [{ field: 'confirmedTotal', value: 7200, evidenceText: '7200 final' }, change], evidence);
    expect(priceRange(trip, next)).toEqual({ low: 7200, high: 7200 });
    expect(applyPatch(fixed, [{ field: 'tolls', value: { kind: 'included' }, evidenceText: 'included' }], evidence)
      .confirmedTotal).toEqual(fixed.confirmedTotal);
  });
  it('keeps a known price after refusal, but allows explicit retraction', () => {
    const q = applyPatch(a, [{ field: 'pricing', refused: true, evidenceText: 'no' },
      { field: 'minKm', refused: true, evidenceText: 'no' }], evidence);
    expect(q.pricing).toEqual(a.pricing);
    expect(q.minKm.status).toBe('refused');
    expect(applyPatch(q, [{ field: 'pricing', clear: true, evidenceText: 'cancel' }], evidence).pricing).toEqual(unknown);
  });
});

describe('stopping and negotiation', () => {
  it('requests missing prices but accepts a confirmed total alone', () => {
    expect(decide(trip, emptyTerms(), emptyTerms(), [])).toEqual({ kind: 'need_price', quote: 'A' });
    expect(decide(trip, a, emptyTerms(), [])).toEqual({ kind: 'need_price', quote: 'B' });
    expect(decide(trip, a, { ...emptyTerms(), confirmedTotal: known(8500) }, [])).toEqual({ kind: 'tie' });
    expect(decide(trip, a, { ...emptyTerms(), pricing: refused }, []).kind).toBe('conditional');
  });
  it('asks a single unknown directly, bundles two and follows a rejection with what_extra', () => {
    const single = { ...flat(7000), tolls: unknown };
    const two = { ...single, parking: unknown };
    expect(decide(trip, a, single, [])).toMatchObject({ question: 'tolls' });
    expect(decide(trip, a, two, [])).toMatchObject({ question: 'confirm_total', proposedTotal: 7000 });
    const first = { quote: 'B', question: 'confirm_total' } as const;
    expect(decide(trip, a, two, [first])).toMatchObject({ question: 'what_extra' });
    expect(decide(trip, a, { ...two, parking: known<Charge>({ kind: 'extra_unstated' }) }, [first]))
      .toMatchObject({ question: 'parking' });
  });
  it('does not repeat refused or exhausted questions, including inside a bundle', () => {
    const q = { ...flat(7000), tolls: refused, parking: unknown };
    expect(decide(trip, a, q, [])).toMatchObject({ question: 'parking' });
    expect(decide(trip, a, q, [{ quote: 'B', question: 'parking' }])).toEqual({
      kind: 'conditional', a: { low: 8500, high: 8500 }, b: { low: 7000, high: null },
      threshold: { quote: 'B', below: 8500 },
    });
    expect(decide(trip, a, { ...b, returnBilled: refused }, []).kind).toBe('conditional');
  });
  it('can ask for a unit after receiving a bare figure, but stops on refusal or exhaustion', () => {
    const q = { ...flat(7200), driverAllowance: fee(500, 'unclear') };
    const first = { quote: 'B', question: 'driverAllowance' } as const;
    expect(decide(round, a, q, [first])).toMatchObject({ question: 'driverAllowance', amount: 500 });
    expect(decide(round, a, q, [first, first]).kind).toBe('conditional');
    const declined = applyPatch(q, [{ field: 'driverAllowance', refused: true, evidenceText: 'later' }], evidence);
    expect(decide(round, a, declined, []).kind).toBe('conditional');
  });
  it('uses the larger swing to break a tie in the number of decisive answers', () => {
    const left = metered(18);
    const right = metered(15);
    // Doubling A proves B cheaper, and single-leg B proves B cheaper.
    // A has the larger billing swing, even after switching the presentation order.
    expect(decide(trip, left, right, [])).toMatchObject({ quote: 'A', question: 'returnBilled' });
    expect(decide(trip, right, left, [])).toMatchObject({ quote: 'B', question: 'returnBilled' });
  });
  it('does not claim a strict winner at equal boundaries', () => {
    expect(decide(trip, flat(6300), b, []).kind).toBe('ask');
    expect(decide(trip, flat(12600), b, []).kind).toBe('ask');
    expect(decide(trip, flat(13000), b, [])).toMatchObject({
      kind: 'winner', quote: 'B', savesAtLeast: 400, savesAtMost: 6700,
    });
  });
  it('only proposes a lower offer against a proven, exact rival total', () => {
    const loser = { ...b, returnBilled: known(true), tolls: unknown };
    expect(counterOffer(trip, a, loser)).toEqual({ kind: 'counter', quote: 'B', targetTotal: 8400, rivalTotal: 8500 });
    expect(counterOffer(trip, loser, a)?.quote).toBe('A');
    for (const other of [a, b, emptyTerms()]) expect(counterOffer(trip, a, other)).toBeNull();
    expect(counterOffer(trip, flat(13000), b)).toBeNull();
  });
  it('every declared winner and savings bound holds for all sampled completions', () => {
    const fields: Field[] = ['returnBilled', 'minKm', 'tolls'];
    for (let mask = 0; mask < 8; mask++) {
      const q = { ...b, returnBilled: known(false), minKm: known({ km: 0, per: 'trip' } as const), tolls: included };
      for (const [i, field] of fields.entries()) if (mask & (1 << i)) Object.assign(q, { [field]: unknown });
      for (const rival of [6000, 6300, 8400, 12600, 17000]) {
        const result = decide(trip, flat(rival), q, []);
        if (result.kind !== 'winner') continue;
        for (const back of mask & 1 ? [1, 2] : [1]) {
          for (const min of mask & 2 ? [0, 400, 900] : [0]) {
            for (const toll of mask & 4 ? [0, 250, 12000] : [0]) {
              const difference = 18 * Math.max(350 * back, min) + toll - rival;
              expect(result.quote).toBe(difference > 0 ? 'A' : 'B');
              expect(Math.abs(difference)).toBeGreaterThanOrEqual(result.savesAtLeast);
              expect(Math.abs(difference)).toBeLessThanOrEqual(result.savesAtMost ?? Infinity);
            }
          }
        }
      }
    }
  });
});
