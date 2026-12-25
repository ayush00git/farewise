import { expect, it } from 'vitest';
import type { QuoteTerms, Trip } from '@/contract';
import { emptyTerms } from '@/engine';
import { retrip } from '@/components/retrip';

const day: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };
const long: Trip = { ...day, days: 3, nights: 2 };
const minimum = (text: string, per: 'day' | 'trip', km = 300): QuoteTerms => ({
  ...emptyTerms(),
  minKm: { status: 'known', value: { km, per }, evidence: { turnId: 't', text } },
});

it('forgets a guessed daily minimum when the trip grows past one day', () => {
  expect(retrip(minimum('300 km minimum', 'day'), day, long).minKm).toEqual({ status: 'unknown' });
});

it.each([
  ['a minimum said to be daily', minimum('300 km minimum per day', 'day'), day, long],
  ['a minimum said to be daily in Hindi', minimum('एक दिन का 300 किलोमीटर', 'day'), day, long],
  ['a whole-trip minimum', minimum('300 km minimum', 'trip'), day, long],
  ['no minimum', minimum('koi minimum nahi', 'day', 0), day, long],
  ['a minimum settled on a longer trip', minimum('haan', 'day'), long, { ...long, days: 4 }],
] as const)('keeps %s', (_, q, from, to) => {
  expect(retrip(q, from, to).minKm).toEqual(q.minKm);
});

it('forgets a total agreed for the old trip', () => {
  const q: QuoteTerms = { ...emptyTerms(), confirmedTotal: { status: 'known', value: 9000, evidence: { turnId: 't', text: 'haan' } } };
  expect(retrip(q, day, { ...day, distanceKm: 400 }).confirmedTotal).toEqual({ status: 'unknown' });
});
