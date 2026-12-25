import type { Charge, Field, PriceRange, QuoteTerms, Range, Trip } from '../contract';
import { chargeFields } from './terms';

function nonnegative(n: number): number {
  if (!Number.isFinite(n) || n < 0) throw new RangeError('Expected a finite non-negative figure');
  return n;
}

function safe(n: number): number {
  if (!Number.isSafeInteger(n)) throw new RangeError('Fare exceeds safe arithmetic limits');
  return n;
}

export function paise(rupees: number): number {
  const raw = nonnegative(rupees) * 100;
  const rounded = safe(Math.round(raw));
  if (Math.abs(raw - rounded) > 1e-6) throw new RangeError('Use at most two decimal places for money');
  return rounded;
}

// Only distance multiplication can produce fractional paise. Round each line
// once, half up, including distances such as 10.075 represented just below a tie.
function line(rate: number, count: number): number {
  if (rate === 0) return 0;
  if (count === Infinity) return Infinity;
  const raw = rate * count;
  return safe(Math.round(raw + Number.EPSILON * raw / 2));
}

export type Unit = Extract<Charge, { kind: 'amount' }>['per'];
export const units = ['trip', 'day', 'night', 'km'] as const;

function chargeCount(unit: Exclude<Unit, 'unclear'>, trip: Trip, billedKm: number) {
  switch (unit) {
    case 'trip': return 1;
    case 'day': return trip.days;
    case 'night': return trip.nights;
    case 'km': return billedKm;
  }
}

export interface Estimate {
  range: Range;
  // Only unresolved terms that can affect this trip, never irrelevant fields.
  open: Field[];
}

export function estimate(trip: Trip, terms: QuoteTerms): Estimate {
  const distance = nonnegative(trip.distanceKm);
  if (distance === 0 || !Number.isSafeInteger(trip.days) || trip.days < 1 ||
      !Number.isSafeInteger(trip.nights) || trip.nights < 0) {
    throw new RangeError('Expected a positive distance and day count, and whole nights');
  }
  if (terms.confirmedTotal.status === 'known') {
    const total = paise(terms.confirmedTotal.value) / 100;
    return { range: { low: total, high: total }, open: [] };
  }

  const open: Field[] = [];
  let low = 0;
  let high = 0;
  let kmLow = distance;
  let kmHigh = distance;
  const price = terms.pricing;
  if (price.status !== 'known') {
    open.push('pricing');
    high = Infinity;
  } else if (price.value.kind === 'flat') {
    const { amount, includedKm, extraPerKm } = price.value;
    low = high = paise(amount);
    // Package allowances refer to the trip as booked. Per-km minimums and
    // empty returns are separate tariff types and do not modify this price.
    if (includedKm === undefined && extraPerKm !== undefined && paise(extraPerKm) > 0) {
      open.push('pricing');
      high = Infinity;
    } else if (includedKm !== undefined && distance > nonnegative(includedKm)) {
      if (extraPerKm === undefined) {
        open.push('pricing');
        high = Infinity;
      } else {
        low = high = safe(low + line(paise(extraPerKm), distance - includedKm));
      }
    }
  } else {
    const rate = paise(price.value.rate);
    const min = terms.minKm;
    // The contract supports a pooled daily minimum over the whole trip.
    const floor = min.status === 'known'
      ? nonnegative(min.value.km) * (min.value.per === 'day' ? trip.days : 1)
      : 0;
    const back = terms.returnBilled;
    if (trip.type === 'one_way') {
      if (back.status === 'known') {
        if (back.value) kmLow = kmHigh = distance * 2;
      } else if (floor < distance * 2) {
        open.push('returnBilled');
        kmHigh = distance * 2;
      }
    }
    kmLow = Math.max(kmLow, floor);
    kmHigh = Math.max(kmHigh, floor);
    if (min.status !== 'known') {
      open.push('minKm');
      kmHigh = Infinity;
    }
    low = line(rate, kmLow);
    high = line(rate, kmHigh);
  }

  for (const field of chargeFields) {
    const term = terms[field];
    if (term.status !== 'known' || term.value.kind === 'extra_unstated') {
      open.push(field);
      high = Infinity;
      continue;
    }
    if (term.value.kind === 'included') continue;
    const { amount, per } = term.value;
    const rate = paise(amount);
    // A missing unit cannot safely be reduced to just "day or trip".
    const possible = per === 'unclear' ? units : [per];
    const minCost = Math.min(...possible.map(unit => line(rate, chargeCount(unit, trip, kmLow))));
    const maxCost = Math.max(...possible.map(unit => line(rate, chargeCount(unit, trip, kmHigh))));
    if (per === 'unclear' && minCost !== maxCost) open.push(field);
    low = safe(low + minCost);
    high = high === Infinity || maxCost === Infinity ? Infinity : safe(high + maxCost);
  }
  return { range: { low: low / 100, high: high === Infinity ? null : high / 100 }, open };
}

export const priceRange: PriceRange = (trip, terms) => estimate(trip, terms).range;
