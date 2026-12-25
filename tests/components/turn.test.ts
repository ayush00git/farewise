import { describe, expect, it } from 'vitest';
import type { QuoteTerms, TermPatch, Trip, UnderstandResponse, ValueCheck } from '@/contract';
import { CHARGES, editTrip, newTalk, openQuestion, promptFor, removeTerms, takeTurn, verdict, type Talk } from '@/components/turn';
import { applyPatch, emptyTerms } from '@/engine';

const trip: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };
const allIn: TermPatch[] = CHARGES.map((field) => ({ field, value: { kind: 'included' }, evidenceText: 'sab included' }));
const flat = (amount: number): TermPatch => ({ field: 'pricing', value: { kind: 'flat', amount }, evidenceText: `${amount}` });
const perKm = (rate: number): TermPatch => ({ field: 'pricing', value: { kind: 'per_km', rate }, evidenceText: `${rate}/km` });
const quote = (...patches: TermPatch[]): QuoteTerms => applyPatch(emptyTerms(), patches, { turnId: 'q', text: '' });
const answer = (patches: TermPatch[], checks: ValueCheck[] = [], offTopic = false): UnderstandResponse => ({ patches, checks, offTopic });
const said = (turnId: string, text = '') => ({ turnId, text });
const check = (patch: TermPatch, amount: number): ValueCheck => ({ kind: 'check_value', quote: 'B', field: patch.field, amount, patch });

/** A costs 8,500 all in, B 7,800 all in, so B wins. */
const settled = (): Talk => newTalk(trip, { A: quote(flat(8500), ...allIn), B: quote(flat(7800), ...allIn) });
const oddToll: TermPatch = { field: 'tolls', value: { kind: 'amount', amount: 20000, per: 'trip' }, evidenceText: 'toll 20000' };

describe('a figure waiting for a yes', () => {
  const waiting = () => takeTurn(settled(), 'B', said('t1', 'toll 20000'), answer([], [check(oddToll, 20000)]));

  it('is asked about, and the old verdict no longer stands', () => {
    expect(verdict(settled())).toMatchObject({ kind: 'winner', quote: 'B' });
    expect(promptFor(waiting()).kind).toBe('check_value');
    expect(verdict(waiting()).kind).not.toBe('winner');
  });

  it.each([
    ['the other driver speaks', (t: Talk) => takeTurn(t, 'A', said('t2'), answer([flat(8600)]))],
    ['the trip is edited', (t: Talk) => editTrip(t, { ...trip, distanceKm: 360 })],
    ['another term is removed', (t: Talk) => removeTerms(t, 'B', ['parking'])],
    ['the driver takes it back', (t: Talk) => takeTurn(t, 'B', said('t2', 'nahi'), answer([], [], true), openQuestion(t))],
  ])('does not bring the old winner back when %s', (_, event) => {
    expect(verdict(event(waiting())).kind).not.toBe('winner');
  });

  it('survives the other driver speaking', () => {
    expect(promptFor(takeTurn(waiting(), 'A', said('t2'), answer([flat(8600)])))).toMatchObject({ kind: 'check_value', quote: 'B' });
  });

  it('counts after a yes, with the recording it was first said in', () => {
    const t = waiting();
    const next = takeTurn(t, 'B', said('t2', 'haan'), answer([t.pending[0]!.check.patch!]), openQuestion(t));
    expect(next.pending).toEqual([]);
    expect(next.quotes.B.tolls).toMatchObject({ status: 'known', value: { amount: 20000 }, evidence: { turnId: 't1' } });
    expect(verdict(next)).toMatchObject({ kind: 'winner', quote: 'A' });
  });

  it('keeps every odd figure from one message, not just the first', () => {
    const parking: TermPatch = { field: 'parking', value: { kind: 'amount', amount: 15000, per: 'trip' }, evidenceText: 'parking 15000' };
    const t = takeTurn(settled(), 'B', said('t1'), answer([], [check(oddToll, 20000), check(parking, 15000)]));
    const next = takeTurn(t, 'B', said('t2', 'haan'), answer([t.pending[0]!.check.patch!]), openQuestion(t));
    expect(promptFor(next)).toMatchObject({ kind: 'check_value', field: 'parking' });
  });

  it('keeps the package a held price belongs to', () => {
    const packaged = newTalk(trip, { A: quote(flat(8500), ...allIn), B: quote({ field: 'pricing', value: { kind: 'flat', amount: 7800, includedKm: 300, extraPerKm: 20 }, evidenceText: '' }, ...allIn) });
    const t = takeTurn(packaged, 'B', said('t1'), answer([], [check(flat(200), 200)]));
    expect(t.pending[0]!.check.patch).toMatchObject({ value: { kind: 'flat', amount: 200, includedKm: 300, extraPerKm: 20 } });
  });
});

describe('removing terms', () => {
  it('starts the quote over when the price goes, so old inclusions cannot join a new price', () => {
    const t = removeTerms(settled(), 'B', ['pricing']);
    expect(t.quotes.B).toEqual(emptyTerms());
    expect(verdict(takeTurn(t, 'B', said('t1'), answer([flat(7900)]))).kind).not.toBe('winner');
  });

  it('removes only the terms asked for otherwise', () => {
    const { B } = removeTerms(settled(), 'B', ['tolls', 'parking']).quotes;
    expect([B.tolls.status, B.parking.status, B.gst.status, B.pricing.status]).toEqual(['unknown', 'unknown', 'known', 'known']);
  });
});

describe('changing the trip', () => {
  const longer = { ...trip, distanceKm: 500 };

  it('asks again for a flat price, which was for the old trip', () => {
    expect(verdict(editTrip(settled(), longer)).kind).toBe('need_price');
  });

  it('keeps the example quote, and a price per km', () => {
    const t = editTrip(newTalk(trip, { A: quote(flat(8500), ...allIn), B: quote(perKm(18), ...allIn) }, true), longer);
    expect(t.quotes.A.pricing.status).toBe('known');
    expect(t.quotes.B.pricing).toMatchObject({ value: { kind: 'per_km', rate: 18 } });
  });

  it('forgets an amount given for the whole old trip, but not that it is extra', () => {
    const toll: TermPatch = { field: 'tolls', value: { kind: 'amount', amount: 400, per: 'trip' }, evidenceText: '400' };
    const daily: TermPatch = { field: 'driverAllowance', value: { kind: 'amount', amount: 500, per: 'day' }, evidenceText: '500 a day' };
    const { B } = editTrip(newTalk(trip, { A: emptyTerms(), B: quote(perKm(18), toll, daily) }), longer).quotes;
    expect(B.tolls).toMatchObject({ value: { kind: 'extra_unstated' } });
    expect(B.driverAllowance).toMatchObject({ value: { amount: 500, per: 'day' } });
  });

  const minimum = (evidenceText: string, per: 'day' | 'trip') => editTrip(
    newTalk(trip, { A: emptyTerms(), B: quote(perKm(18), { field: 'minKm', value: { km: 300, per }, evidenceText }) }),
    { ...trip, days: 3, nights: 2 },
  ).quotes.B.minKm.status;
  it('forgets a guessed daily minimum when the trip grows past one day', () => expect(minimum('300 km minimum', 'day')).toBe('unknown'));
  it('keeps a minimum said to be daily, or for the trip', () => {
    expect(minimum('एक दिन का 300 किलोमीटर', 'day')).toBe('known');
    expect(minimum('300 km minimum', 'trip')).toBe('known');
  });
});

describe('unclear answers', () => {
  it('leaves the example quote alone when Driver A says nothing useful', () => {
    const t = takeTurn(newTalk(trip, { A: quote(flat(8500), ...allIn), B: emptyTerms() }, true), 'A', said('t1', 'hello'), answer([], [], true));
    expect(t.sample).toBe(true);
    expect(t.quotes.A.pricing.status).toBe('known');
  });

  it('asks an unclear question once more, then moves on', () => {
    let t = newTalk(trip, { A: quote(flat(8500), ...allIn), B: quote(perKm(18), ...allIn, { field: 'minKm', value: { km: 0, per: 'trip' }, evidenceText: '' }) });
    const q = openQuestion(t);
    expect(q).toMatchObject({ question: 'returnBilled' });
    t = takeTurn(t, 'B', said('t1'), answer([], [], true), q);
    expect(promptFor(t).kind).toBe('reprompt');
    t = takeTurn(t, 'B', said('t2'), answer([], [], true), q);
    expect(promptFor(t).kind).toBe('conditional');
  });
});
