import type {
  Asked, Decision, Field, PackageLimits, Question, QuoteId, QuoteTerms, Reprompt, Sayable, TermPatch, Trip, UnderstandResponse, ValueCheck,
} from '@/contract';
import { applyPatch, decide, emptyTerms, priceRange } from '@/engine';

/**
 * What the conversation knows, and how each event changes it. Pure, and shared by the page and
 * the live accuracy checks, so what is measured is what people use.
 */
export interface Talk {
  trip: Trip;
  quotes: Record<QuoteId, QuoteTerms>;
  asked: Asked;
  /** Unusual figures waiting for a yes, oldest first. Until then the term counts as unknown. */
  pending: Pending[];
  reprompt: Reprompt | null;
  /** How often each open question has gone unanswered, by driver and question. */
  misses: Record<string, number>;
  /** Limits of a package whose price is open: said on their own, or left by a price taken back. */
  limits: Partial<Record<QuoteId, PackageLimits>>;
  /** The driver named an extra we have no field for. No "rest is included" settles it: only a total or a new all-in price does. */
  open: Partial<Record<QuoteId, boolean>>;
}

export interface Pending {
  check: ValueCheck;
  /** The turn the figure was said in, so its evidence points at the right recording. */
  turn: Said;
  /** The term as it stood before the odd figure. */
  before: QuoteTerms[Field];
}

export interface Said {
  turnId: string;
  text: string;
}

export const CHARGES = ['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'] as const;
const SAYS_DAILY = /\bdin\b|\bday|daily|\broz|दिन|रोज/i;
const SAYS_NO = /(?:^|[\s,.।])(?:nahi+n?|nai|no|nope|not|wrong|galat|नहीं|नही|गलत|ग़लत)(?=$|[\s,.।!])/i;
const UNKNOWN = { status: 'unknown' } as const;
const clear = (field: Field) => ({ field, clear: true, evidenceText: '' }) as TermPatch;

export function newTalk(trip: Trip, quotes: Talk['quotes']): Talk {
  return { trip, quotes, asked: [], pending: [], reprompt: null, misses: {}, limits: {}, open: {} };
}

/**
 * The terms the decision may rely on. While an extra is open the fare has no upper limit, however
 * many charges are settled, so that quote can still lose but it can never win.
 */
export function reliable(t: Talk, id: QuoteId): QuoteTerms {
  const q = t.quotes[id];
  if (!t.open[id] || q.confirmedTotal.status === 'known' || priceRange(t.trip, q).high === null) return q;
  const free = CHARGES.filter((f) => { const c = q[f]; return c.status === 'known' && c.value.kind === 'included'; });
  const askedAlready = free.find((f) => t.asked.some((a) => a.quote === id && a.question === f));
  return { ...q, [askedAlready ?? free[0] ?? 'gst']: UNKNOWN };
}

export const verdict = (t: Talk): Decision => decide(t.trip, reliable(t, 'A'), reliable(t, 'B'), t.asked);

export const promptFor = (t: Talk): Sayable => t.pending[0]?.check ?? t.reprompt ?? verdict(t);

/** The driver the line on screen is about, "sorry, say that again" included. After a verdict it is B. */
export function awaits(t: Talk): QuoteId {
  const p = promptFor(t);
  return 'quote' in p && p.kind !== 'winner' ? p.quote : 'B';
}

/** What a driver is being asked right now, if anything. */
export function openQuestion(t: Talk): Question | ValueCheck | undefined {
  if (t.pending[0]) return t.pending[0].check;
  const d = verdict(t);
  return d.kind === 'ask' ? d : undefined;
}

export function heardNothing(t: Talk, quote: QuoteId): Talk {
  return { ...t, reprompt: { kind: 'reprompt', quote, reason: 'no_speech' } };
}

/** `question` is the one this driver was answering, if they were asked one. */
export function takeTurn(t: Talk, quote: QuoteId, said: Said, answer: UnderstandResponse, question?: Question | ValueCheck): Talk {
  const { checks, offTopic } = answer;
  const standing = t.quotes[quote];
  // "I cover the rest" is about what has not been named, so it cannot undo "toll ₹1,000 extra" or "I can't say the toll yet".
  const isExtra = (f: Field) => {
    const term = standing[f];
    return term.status === 'refused' || (term.status === 'known' && typeof term.value === 'object' && 'kind' in term.value && (term.value.kind === 'amount' || term.value.kind === 'extra_unstated'));
  };
  const included = (p: TermPatch) => 'value' in p && typeof p.value === 'object' && 'kind' in p.value && p.value.kind === 'included';
  const allIn = answer.patches.some((p) => p.field === 'pricing' && 'value' in p) && CHARGES.every((f) => answer.patches.some((p) => p.field === f && included(p) && !answer.rest?.includes(f)));
  const settled = allIn || answer.final === true || answer.patches.some((p) => p.field === 'confirmedTotal' && 'value' in p);
  const open = answer.open === true || (t.open[quote] === true && !settled);
  const patches = answer.patches.filter((p) => !(answer.rest?.includes(p.field) && !answer.final && (t.open[quote] || isExtra(p.field) || t.pending.some((x) => x.check.quote === quote && x.check.field === p.field))));
  const learned = patches.length > 0 || checks.length > 0 || answer.limits !== undefined;
  const touched = new Set<Field>([...patches, ...checks].map((x) => x.field));
  // New limits also belong to a price still waiting for a yes, and to the one it may fall back to.
  const pending = answer.limits ? t.pending.map((p) => (p.check.quote === quote ? relimit(p, answer.limits!) : p)) : t.pending;
  const own = pending.filter((p) => p.check.quote === quote);

  // The odd figure this driver was just asked to confirm.
  const settling = question?.kind === 'check_value' ? own.find((p) => same(t.pending[pending.indexOf(p)]!.check, question)) : undefined;
  const isYes = (p: TermPatch) => question?.kind === 'check_value' && settling !== undefined && question.patch !== undefined && same(p, question.patch);
  const confirmed = patches.some(isYes);
  const rejected = settling !== undefined && !confirmed && (touched.has(settling.check.field) || SAYS_NO.test(said.text));

  let base = standing;
  for (const { check, before } of own) {
    // A correction builds on the term as it stood before the odd figure, so a package keeps its limits.
    const corrected = [...patches.filter((p) => 'value' in p && !isYes(p)), ...checks].some((x) => x.field === check.field);
    if (corrected) base = { ...base, [check.field]: before };
  }
  // A yes counts from where the figure was said, not from the yes.
  let terms = applyPatch(base, patches.some(isYes) ? [settling!.check.patch!] : [], settling?.turn ?? said);
  terms = applyPatch(terms, patches.filter((p) => !isYes(p)), said);

  const held = checks.map((check): Pending => {
    const before = terms[check.field];
    const merged = check.patch && applyPatch(terms, [check.patch], said)[check.field];
    const patch = check.patch && merged?.status === 'known' ? ({ ...check.patch, value: merged.value } as TermPatch) : check.patch;
    return { check: { ...check, patch }, turn: said, before };
  });
  terms = applyPatch(terms, checks.map((c) => clear(c.field)), said);

  // A package keeps its limits while its price is being corrected, and may state them later.
  let limits: PackageLimits | undefined = flatPrice(standing) && terms.pricing.status !== 'known' ? limitsOf(flatPrice(standing)!) : t.limits[quote];
  if (answer.limits) limits = { ...limits, ...answer.limits };
  const price = flatPrice(terms);
  if (price && limits && terms.pricing.status === 'known') {
    const { turnId, text, ...clip } = terms.pricing.evidence;
    const own = price.includedKm !== undefined || price.extraPerKm !== undefined;
    const value = { ...(own ? {} : limits), ...price, ...answer.limits };
    terms = applyPatch(terms, [{ field: 'pricing', value, evidenceText: text, ...clip }], { turnId, text });
  }
  if (terms.pricing.status === 'known') limits = undefined;

  // Ask an unanswered question once more, then move on rather than nag.
  const key = `${quote}|${question?.kind === 'ask' ? question.question : (question?.field ?? 'price')}`;
  const resolved =
    question === undefined ? learned || !offTopic
    : question.kind === 'check_value' ? confirmed || rejected
    : question.question === 'confirm_total' || question.question === 'what_extra' ? learned || !offTopic
    : touched.has(question.question) || (!learned && !offTopic);
  const { [key]: missed = 0, ...others } = t.misses;
  const retry = !resolved && missed < 1;

  let asked = question?.kind === 'ask' && !retry ? [...t.asked, { quote: question.quote, question: question.question }] : t.asked;
  const dropped = settling !== undefined && !confirmed && !retry;
  // A figure the driver took back leaves its question open again.
  if (dropped) asked = asked.filter((a) => !(a.quote === quote && a.question === settling.check.field));

  return {
    ...t,
    quotes: { ...t.quotes, [quote]: terms },
    asked,
    pending: [...pending.filter((p) => (p === settling ? !confirmed && !dropped : p.check.quote !== quote || !touched.has(p.check.field))), ...held],
    reprompt: retry && offTopic ? { kind: 'reprompt', quote, reason: 'off_topic' } : null,
    misses: retry ? { ...others, [key]: missed + 1 } : others,
    limits: { ...t.limits, [quote]: limits },
    open: { ...t.open, [quote]: open },
  };
}

function relimit(p: Pending, limits: PackageLimits): Pending {
  const { patch } = p.check;
  if (patch?.field !== 'pricing') return p;
  const check = 'value' in patch && patch.value.kind === 'flat' ? { ...p.check, patch: { ...patch, value: { ...patch.value, ...limits } } } : p.check;
  const before = p.before.status === 'known' && typeof p.before.value === 'object' && 'kind' in p.before.value && p.before.value.kind === 'flat'
    ? { ...p.before, value: { ...p.before.value, ...limits } } as Pending['before'] : p.before;
  return { ...p, check, before };
}

const flatPrice = (q: QuoteTerms) => (q.pricing.status === 'known' && q.pricing.value.kind === 'flat' ? q.pricing.value : undefined);
const limitsOf = ({ includedKm, extraPerKm }: PackageLimits): PackageLimits => ({
  ...(includedKm !== undefined && { includedKm }),
  ...(extraPerKm !== undefined && { extraPerKm }),
});

/** Answers given for the old trip may not settle the new one, so questions may be asked again. */
export function editTrip(t: Talk, trip: Trip): Talk {
  const quotes = {
    A: requote(t, 'A', trip),
    B: requote(t, 'B', trip),
  };
  // A per-km quote survives the change, and so does an extra it left open.
  const open = { A: t.open.A && quotes.A.pricing.status === 'known', B: t.open.B && quotes.B.pricing.status === 'known' };
  return { ...newTalk(trip, quotes), open };
}

/** What a quote still tells us once the trip has changed. */
function requote(t: Talk, id: QuoteId, to: Trip): QuoteTerms {
  const q = t.quotes[id];
  const from = t.trip;
  const held = t.pending.filter((p) => p.check.quote === id && p.check.field === 'pricing');
  const prices = [q.pricing, ...held.map((p) => p.before)].flatMap((x) => (x.status === 'known' ? [x.value] : [])).concat(held.flatMap((p) => (p.check.patch && 'value' in p.check.patch ? [p.check.patch.value] : [])));
  // "₹8,500 for everything" was the price of the old trip and says nothing about this one.
  if (t.limits[id] || prices.some((p) => typeof p === 'object' && 'kind' in p && p.kind === 'flat')) return emptyTerms();
  const next: QuoteTerms = { ...q, confirmedTotal: UNKNOWN };
  // "Return bhi lagega" meant something else on a round trip.
  if (from.type !== to.type) next.returnBilled = UNKNOWN;
  for (const f of CHARGES) {
    const c = next[f];
    // "Toll ₹400 for the trip": still extra, but no longer ₹400.
    if (c.status === 'known' && c.value.kind === 'amount' && c.value.per === 'trip') next[f] = { ...c, value: { kind: 'extra_unstated' } };
  }
  // On a one-day trip "300 km minimum" is taken as per day without asking, because it makes no
  // difference. Over several days it does, so forget the guess and let the engine ask.
  const min = q.minKm;
  const guessed = min.status === 'known' && min.value.per === 'day' && min.value.km > 0 && !SAYS_DAILY.test(min.evidence.text);
  if (guessed && from.days === 1 && to.days > 1) next.minKm = UNKNOWN;
  return next;
}

/** Removing the price starts that quote over: its "all included" belonged to that price. */
export function removeTerms(t: Talk, quote: QuoteId, fields: Field[]): Talk {
  const all = fields.includes('pricing');
  return {
    ...t,
    quotes: { ...t.quotes, [quote]: all ? emptyTerms() : applyPatch(t.quotes[quote], fields.map(clear), { turnId: '', text: '' }) },
    asked: t.asked.filter((a) => a.quote !== quote),
    pending: t.pending.filter((p) => p.check.quote !== quote || (!all && !fields.includes(p.check.field))),
    reprompt: null,
    misses: {},
    limits: all ? { ...t.limits, [quote]: undefined } : t.limits,
    open: all ? { ...t.open, [quote]: false } : t.open,
  };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
