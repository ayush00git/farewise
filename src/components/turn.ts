import type {
  Asked, Decision, Field, Question, QuoteId, QuoteTerms, Reprompt, Sayable, TermPatch, Trip, UnderstandResponse, ValueCheck,
} from '@/contract';
import { applyPatch, decide, emptyTerms } from '@/engine';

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
  /** Unclear answers in a row to the same question. */
  misses: number;
  /** Driver A is still the example quote. */
  sample: boolean;
}

export interface Pending {
  check: ValueCheck;
  /** The turn the figure was said in, so its evidence points at the right recording. */
  turn: Said;
}

export interface Said {
  turnId: string;
  text: string;
}

export const CHARGES = ['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'] as const;
const SAYS_DAILY = /\bdin\b|\bday|daily|\broz|दिन|रोज/i;
const UNKNOWN = { status: 'unknown' } as const;
const clear = (field: Field) => ({ field, clear: true, evidenceText: '' }) as TermPatch;

export function newTalk(trip: Trip, quotes: Talk['quotes'], sample = false): Talk {
  return { trip, quotes, asked: [], pending: [], reprompt: null, misses: 0, sample };
}

export const verdict = (t: Talk): Decision => decide(t.trip, t.quotes.A, t.quotes.B, t.asked);

export const promptFor = (t: Talk): Sayable => t.pending[0]?.check ?? t.reprompt ?? verdict(t);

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
  const { patches, checks, offTopic } = answer;
  const learned = patches.length > 0 || checks.length > 0;
  const replacesSample = t.sample && quote === 'A' && learned;
  const base = replacesSample ? emptyTerms() : t.quotes[quote];

  // A yes to "₹1 crore per km, really?" counts from where the figure was said, not from the yes.
  const settled = question?.kind === 'check_value' ? t.pending.find((p) => same(p.check, question)) : undefined;
  const confirmed = settled?.check.patch !== undefined && patches.length === 1 && same(patches[0], settled.check.patch);
  let terms = applyPatch(base, patches, confirmed ? settled!.turn : said);

  const held = checks.map((check): Pending => {
    // Worked out before the old term is cleared, so a price keeps the package it corrects.
    const term = check.patch && applyPatch(terms, [check.patch], said)[check.field];
    const patch = check.patch && term?.status === 'known' ? ({ ...check.patch, value: term.value } as TermPatch) : check.patch;
    return { check: { ...check, patch }, turn: said };
  });
  terms = applyPatch(terms, checks.map((c) => clear(c.field)), said);

  const touched = new Set<Field>([...patches, ...checks].map((x) => x.field));
  const pending = [...t.pending.filter((p) => p !== settled && !(p.check.quote === quote && touched.has(p.check.field))), ...held];

  // Ask an unclear question once more, then move on rather than nag.
  const answered = question?.kind === 'ask' ? question : undefined;
  const unclear = offTopic && question?.kind !== 'check_value';
  const again = unclear && !(answered && t.misses >= 1);
  let asked = answered && !again ? [...t.asked, { quote: answered.quote, question: answered.question }] : t.asked;
  // A figure the driver took back leaves its question open again.
  if (settled && !confirmed) asked = asked.filter((a) => !(a.quote === settled.check.quote && a.question === settled.check.field));

  return {
    ...t,
    quotes: { ...t.quotes, [quote]: terms },
    sample: t.sample && !replacesSample,
    asked,
    pending,
    reprompt: again ? { kind: 'reprompt', quote, reason: 'off_topic' } : null,
    misses: again ? t.misses + 1 : 0,
  };
}

/** Answers given for the old trip may not settle the new one, so questions may be asked again. */
export function editTrip(t: Talk, trip: Trip): Talk {
  const quotes = {
    A: t.sample ? t.quotes.A : requote(t.quotes.A, t.trip, trip),
    B: requote(t.quotes.B, t.trip, trip),
  };
  return { ...newTalk(trip, quotes, t.sample) };
}

/** What a quote still tells us once the trip has changed. */
function requote(q: QuoteTerms, from: Trip, to: Trip): QuoteTerms {
  // "₹8,500 for everything" was the price of the old trip and says nothing about this one.
  if (q.pricing.status === 'known' && q.pricing.value.kind === 'flat') return emptyTerms();
  const next: QuoteTerms = { ...q, confirmedTotal: UNKNOWN };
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
    misses: 0,
  };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
