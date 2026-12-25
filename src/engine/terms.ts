import type { ApplyPatch, ChargeField, EmptyTerms, Evidence, Pricing, QuoteTerms } from '../contract';

export const chargeFields = [
  'driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst',
] as const satisfies readonly ChargeField[];

export const emptyTerms: EmptyTerms = () => ({
  pricing: { status: 'unknown' },
  minKm: { status: 'unknown' },
  returnBilled: { status: 'unknown' },
  driverAllowance: { status: 'unknown' },
  tolls: { status: 'unknown' },
  parking: { status: 'unknown' },
  stateTax: { status: 'unknown' },
  nightCharge: { status: 'unknown' },
  gst: { status: 'unknown' },
  confirmedTotal: { status: 'unknown' },
});

// Contract values are primitives or flat records. Repeating a fact in new words
// updates its evidence but should not cancel an agreed total.
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && Reflect.get(b, key) === value);
}

function updatedPrice(previous: QuoteTerms['pricing'], value: Pricing): Pricing {
  // An amount-only correction keeps the existing package. Stating either
  // distance term defines a new package, even when the stated figure is zero.
  if (previous.status === 'known' && previous.value.kind === 'flat' &&
      value.kind === 'flat' && value.includedKm === undefined && value.extraPerKm === undefined) {
    return { ...previous.value, amount: value.amount };
  }
  return value;
}

export const applyPatch: ApplyPatch = (terms, patches, turn) => {
  const next: QuoteTerms = { ...terms };
  let changed = false;
  let totalPatched = false;
  for (const patch of patches) {
    const { field, evidenceText, start, end } = patch;
    const old = next[field];
    const evidence: Evidence = { turnId: turn.turnId, text: evidenceText };
    // Do not attach the entire recording's timestamps to a single clause.
    const from = start ?? (evidenceText === turn.text ? turn.start : undefined);
    const to = end ?? (evidenceText === turn.text ? turn.end : undefined);
    if (from !== undefined) evidence.start = from;
    if (to !== undefined) evidence.end = to;

    if ('refused' in patch) {
      // A refusal to repeat an established price is not a retraction.
      // An unpriced extra or an unspecified billing unit is still an open
      // question. A refusal here must not cause another request for that fee.
      if (old.status !== 'known' || (typeof old.value === 'object' && 'kind' in old.value &&
          (old.value.kind === 'extra_unstated' || (old.value.kind === 'amount' && old.value.per === 'unclear')))) {
        next[field] = { status: 'refused', evidence };
      }
      continue;
    }
    if (field === 'confirmedTotal') totalPatched = true;
    if ('clear' in patch) {
      next[field] = { status: 'unknown' };
      changed = true;
      continue;
    }
    const value = patch.field === 'pricing' ? updatedPrice(next.pricing, patch.value) : patch.value;
    if (old.status !== 'known' || !sameValue(old.value, value)) changed = true;
    // The patch union ties value to field. A computed indexed write otherwise
    // requires an intersection of the values of every field.
    Object.assign(next, { [field]: { status: 'known', value, evidence } });
  }
  if (changed && !totalPatched && next.confirmedTotal.status === 'known') {
    next.confirmedTotal = { status: 'unknown' };
  }
  return next;
};
