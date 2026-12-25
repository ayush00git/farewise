import type { QuoteTerms, Trip } from '@/contract';

const SAYS_DAILY = /\bdin\b|\bday|daily|\broz|दिन|रोज/i;

/** What a quote still tells us once the trip has changed. */
export function retrip(q: QuoteTerms, from: Trip, to: Trip): QuoteTerms {
  const next: QuoteTerms = { ...q, confirmedTotal: { status: 'unknown' } };
  // On a one-day trip "300 km minimum" is taken as per day without asking, because it makes no
  // difference. Over several days it does, so forget the guess and let the engine ask.
  const min = q.minKm;
  const guessed = min.status === 'known' && min.value.per === 'day' && min.value.km > 0 && !SAYS_DAILY.test(min.evidence.text);
  if (guessed && from.days === 1 && to.days > 1) next.minKm = { status: 'unknown' };
  return next;
}
