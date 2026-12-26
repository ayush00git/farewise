import { describe, expect, it } from 'vitest';
import type { QuoteTerms, TermPatch, Trip, UnderstandResponse, ValueCheck } from '@/contract';
import { awaits, CHARGES, editTrip, newTalk, openQuestion, promptFor, removeTerms, takeTurn, verdict, type Talk } from '@/components/turn';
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

  it('forgets a flat price for the old trip, and keeps a price per km', () => {
    const t = editTrip(newTalk(trip, { A: quote(flat(8500), ...allIn), B: quote(perKm(18), ...allIn) }), longer);
    expect(t.quotes.A.pricing.status).toBe('unknown');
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
  it('leaves a quote alone when its driver says nothing useful', () => {
    const t = takeTurn(newTalk(trip, { A: quote(flat(8500), ...allIn), B: emptyTerms() }), 'A', said('t1', 'hello'), answer([], [], true));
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

describe('odd sequences found in review', () => {
  const packaged = (): Talk => newTalk(trip, {
    A: quote(flat(8500), ...allIn),
    B: quote({ field: 'pricing', value: { kind: 'flat', amount: 7800, includedKm: 300, extraPerKm: 20 }, evidenceText: '' }, ...allIn),
  });
  const misheard = () => takeTurn(packaged(), 'B', said('t1', '200'), answer([], [check(flat(200), 200)]));

  it('keeps the package limits when an odd price is corrected instead of confirmed', () => {
    const t = misheard();
    const next = takeTurn(t, 'B', said('t2', 'No, I meant 7,700, same package'), answer([flat(7700)]), openQuestion(t));
    expect(next.quotes.B.pricing).toMatchObject({ value: { amount: 7700, includedKm: 300, extraPerKm: 20 } });
    expect(verdict(next)).toMatchObject({ kind: 'winner', quote: 'A', savesAtLeast: 200 });
  });

  it('forgets a flat quote when the trip changes while its price is in doubt', () => {
    let t = editTrip(misheard(), { ...trip, distanceKm: 400 });
    expect(t.quotes.B).toEqual(emptyTerms());
    t = takeTurn(t, 'A', said('t2'), answer([flat(8500), ...allIn]));
    expect(verdict(takeTurn(t, 'B', said('t3'), answer([flat(7900)]))).kind).not.toBe('winner');
  });

  it('forgets the return leg when the trip type changes', () => {
    const t = newTalk({ ...trip, type: 'round_trip' }, { A: emptyTerms(), B: quote(perKm(16), { field: 'returnBilled', value: true, evidenceText: 'return bhi' }) });
    expect(editTrip(t, trip).quotes.B.returnBilled.status).toBe('unknown');
    expect(editTrip(t, { ...t.trip, distanceKm: 400 }).quotes.B.returnBilled.status).toBe('known');
  });

  it('asks about an odd figure again when the reply is about something else, but only once', () => {
    let t = takeTurn(settled(), 'B', said('t1', 'toll 20000'), answer([], [check(oddToll, 20000)]));
    t = takeTurn(t, 'B', said('t2', 'Can you say that again?'), answer([], [], true), openQuestion(t));
    expect(promptFor(t)).toMatchObject({ kind: 'check_value', amount: 20000 });
    t = takeTurn(t, 'B', said('t3', 'Hello?'), answer([], [], true), openQuestion(t));
    expect(promptFor(t).kind).not.toBe('check_value');
    expect(verdict(t).kind).not.toBe('winner');
  });

  const askingReturn = (): Talk => newTalk(trip, { A: quote(flat(8500), ...allIn), B: quote(perKm(18), ...allIn, { field: 'minKm', value: { km: 0, per: 'trip' }, evidenceText: '' }) });

  it('still asks its question after the driver corrects something else', () => {
    const t = askingReturn();
    const next = takeTurn(t, 'B', said('t1', 'make that 17'), answer([perKm(17)]), openQuestion(t));
    expect(promptFor(next)).toMatchObject({ kind: 'ask', question: 'returnBilled' });
  });

  it('counts unclear answers separately for each driver', () => {
    let t = askingReturn();
    t = takeTurn(t, 'A', said('t1'), answer([], [], true));
    t = takeTurn(t, 'B', said('t2'), answer([], [], true), openQuestion(t));
    expect(promptFor(t).kind).toBe('reprompt');
    expect(verdict(t).kind).toBe('ask');
  });

  it('repeats the plain request for a price after two unclear replies', () => {
    let t = newTalk(trip, { A: quote(flat(8500), ...allIn), B: emptyTerms() });
    t = takeTurn(t, 'B', said('t1'), answer([], [], true));
    t = takeTurn(t, 'B', said('t2'), answer([], [], true));
    expect(promptFor(t).kind).toBe('need_price');
  });

  it('points each term at its own recording when a yes comes with something new', () => {
    const t = takeTurn(settled(), 'B', said('t1', 'toll 20000'), answer([], [check(oddToll, 20000)]));
    const parking: TermPatch = { field: 'parking', value: { kind: 'included' }, evidenceText: 'parking included' };
    const { B } = takeTurn(t, 'B', said('t2', 'haan, parking included'), answer([t.pending[0]!.check.patch!, parking]), openQuestion(t)).quotes;
    expect(B.tolls).toMatchObject({ evidence: { turnId: 't1' } });
    expect(B.parking).toMatchObject({ evidence: { turnId: 't2' } });
  });
});

it('never loops or names a loser, whatever order things happen in', () => {
  let seed = 11;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const items: TermPatch[] = [flat(7000), flat(9500), perKm(14), perKm(26), ...allIn, oddToll,
    { field: 'returnBilled', value: true, evidenceText: '' }, { field: 'returnBilled', value: false, evidenceText: '' },
    { field: 'minKm', value: { km: 0, per: 'trip' }, evidenceText: '' }, { field: 'gst', value: { kind: 'extra_unstated' }, evidenceText: '' }];
  for (let run = 0; run < 400; run++) {
    let t = newTalk(trip, { A: quote(flat(8500), ...allIn), B: emptyTerms() });
    for (let step = 0; step < 12; step++) {
      const id = rnd(3) ? 'B' : 'A';
      const open = openQuestion(t);
      const q = open?.quote === id ? open : undefined;
      const p = items[rnd(items.length)]!;
      const kind = rnd(6);
      if (kind === 0) t = takeTurn(t, id, said(`s${step}`), answer([], [], true), q);
      else if (kind === 1) t = takeTurn(t, id, said(`s${step}`), answer([], [{ ...check(p, 1), quote: id }]), q);
      else if (kind === 2) t = editTrip(t, { ...trip, distanceKm: 300 + rnd(200) });
      else if (kind === 3) t = removeTerms(t, id, [p.field]);
      else t = takeTurn(t, id, said(`s${step}`), answer([p]), q);
      // A figure in doubt is never part of a quote.
      for (const x of t.pending) expect(t.quotes[x.check.quote][x.check.field].status).toBe('unknown');
    }
    // However unhelpful the drivers are, the questions run out.
    for (let i = 0; i < 60; i++) {
      const open = openQuestion(t);
      if (!open) break;
      t = takeTurn(t, open.quote, said('x'), answer([], [], true), open);
    }
    expect(openQuestion(t)).toBeUndefined();
  }
});

it('starts with nobody\'s price, and asks Driver A and then Driver B', () => {
  let t = newTalk(trip, { A: emptyTerms(), B: emptyTerms() });
  expect(promptFor(t)).toMatchObject({ kind: 'need_price', quote: 'A' });
  t = takeTurn(t, 'A', said('t1'), answer([flat(8500), ...allIn]));
  expect(promptFor(t)).toMatchObject({ kind: 'need_price', quote: 'B' });
});

describe('whose words come next', () => {
  it('stays with the driver who was not understood, even after a verdict', () => {
    const t = takeTurn(settled(), 'A', said('t1', 'hello?'), answer([], [], true));
    expect(promptFor(t)).toMatchObject({ kind: 'reprompt', quote: 'A' });
    expect(awaits(t)).toBe('A');
    const fixed = takeTurn(t, 'A', said('t2', '7300'), answer([flat(7300), ...allIn]));
    expect(verdict(fixed)).toMatchObject({ kind: 'winner', quote: 'A' });
  });

  it('follows the figure being checked, and is B after a verdict', () => {
    const waiting = takeTurn(settled(), 'B', said('t1', 'toll 20000'), answer([], [check(oddToll, 20000)]));
    expect(awaits(takeTurn(waiting, 'A', said('t2', 'hello?'), answer([], [], true)))).toBe('B');
    expect(awaits(settled())).toBe('B');
    expect(awaits(newTalk(trip, { A: emptyTerms(), B: quote(flat(7800), ...allIn) }))).toBe('A');
  });
});
