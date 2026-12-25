/**
 * Types shared by the engine, the Sarvam layer and the screens.
 * Frozen: change only when both sides agree.
 */

export type QuoteId = 'A' | 'B';
export type Lang = 'hi-IN' | 'en-IN';

export interface Trip {
  /** one_way: the one-way distance. round_trip: the total distance, never doubled again. */
  distanceKm: number;
  type: 'one_way' | 'round_trip';
  days: number;
  nights: number;
}

export interface Evidence {
  turnId: string;
  /** The driver's exact words. */
  text: string;
  /** Seconds into the recording, when the words came from audio. */
  start?: number;
  end?: number;
}

export type Term<T> =
  | { status: 'known'; value: T; evidence: Evidence }
  | { status: 'unknown' }
  | { status: 'refused'; evidence: Evidence };

export type Charge =
  | { kind: 'included' }
  | { kind: 'amount'; amount: number; per: 'trip' | 'day' | 'night' | 'km' | 'unclear' }
  /** Said to be extra, but no figure was given. */
  | { kind: 'extra_unstated' };

export type Pricing =
  | { kind: 'per_km'; rate: number }
  | { kind: 'flat'; amount: number; includedKm?: number; extraPerKm?: number };

export interface QuoteTerms {
  pricing: Term<Pricing>;
  /** km: 0 means the driver said there is no minimum. */
  minKm: Term<{ km: number; per: 'day' | 'trip' }>;
  /** Is the empty return billed on a one-way trip? Has no effect on flat prices or round trips. */
  returnBilled: Term<boolean>;
  driverAllowance: Term<Charge>;
  tolls: Term<Charge>;
  parking: Term<Charge>;
  stateTax: Term<Charge>;
  nightCharge: Term<Charge>;
  gst: Term<Charge>;
  /** The driver agreed to this total with everything included. Overrides the other terms. */
  confirmedTotal: Term<number>;
}

export type Field = keyof QuoteTerms;
export type ChargeField = 'driverAllowance' | 'tolls' | 'parking' | 'stateTax' | 'nightCharge' | 'gst';

type KnownValue<K extends Field> = Extract<QuoteTerms[K], { status: 'known' }>['value'];

/** One change to a quote. "Everything included" arrives expanded, one patch per charge. */
export type TermPatch = {
  [K in Field]: { field: K; evidenceText: string; start?: number; end?: number } & (
    | { value: KnownValue<K> }
    | { refused: true }
    | { clear: true }
  );
}[Field];

/** Whole rupees or paise-exact rupees. high: null means no upper limit is known. */
export interface Range {
  low: number;
  high: number | null;
}

export type QuestionId = Field | 'confirm_total' | 'what_extra';

export interface Question {
  kind: 'ask';
  quote: QuoteId;
  question: QuestionId;
  distanceKm: number;
  /** For confirm_total: the total to read out, everything included. */
  proposedTotal?: number;
  /** For a charge whose amount is known but whose unit is not: "Rs 500 per day or for the trip?" */
  amount?: number;
  why: string;
}

export type Asked = Pick<Question, 'quote' | 'question'>[];

export interface Skipped {
  field: Field;
  quote: QuoteId;
  reason: string;
}

export type Decision =
  | { kind: 'winner'; quote: QuoteId; savesAtLeast: number; savesAtMost: number | null; skipped: Skipped[] }
  | Question
  | { kind: 'conditional'; a: Range; b: Range; threshold?: { quote: QuoteId; below: number } }
  | { kind: 'tie' }
  | { kind: 'need_price'; quote: QuoteId };

export interface CounterOffer {
  kind: 'counter';
  quote: QuoteId;
  targetTotal: number;
  rivalTotal: number;
}

/** A figure so unusual that it must be confirmed before it counts. */
export interface ValueCheck {
  kind: 'check_value';
  quote: QuoteId;
  field: Field;
  amount: number;
  /** Applied as is once the driver confirms the figure. */
  patch?: TermPatch;
}

export interface Reprompt {
  kind: 'reprompt';
  quote: QuoteId;
  reason: 'no_speech' | 'off_topic';
}

export type Sayable = Decision | CounterOffer | ValueCheck | Reprompt;

/* Engine, exported from src/engine/index.ts */
export type EmptyTerms = () => QuoteTerms;
export type ApplyPatch = (terms: QuoteTerms, patches: TermPatch[], turn: Evidence) => QuoteTerms;
export type PriceRange = (trip: Trip, terms: QuoteTerms) => Range;
export type Decide = (trip: Trip, a: QuoteTerms, b: QuoteTerms, asked: Asked) => Decision;
export type MakeCounterOffer = (trip: Trip, a: QuoteTerms, b: QuoteTerms) => CounterOffer | null;

/* Phrases, exported from src/phrases/index.ts */
export type Say = (input: Sayable, lang: Lang) => string;

/* HTTP API between the screens and src/server */
export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface ListenResponse {
  text: string;
  lang: string | null;
  words: Word[];
}

export interface UnderstandRequest {
  quote: QuoteId;
  text: string;
  words?: Word[];
  question?: Question | ValueCheck;
  /** Length of the trip, so an unstated "per day" can be queried when it matters. */
  days?: number;
}

export interface UnderstandResponse {
  patches: TermPatch[];
  /** Figures held back until the driver confirms them. */
  checks: ValueCheck[];
  offTopic: boolean;
  /** Fields covered only by "the rest is included". They never undo a charge named earlier. */
  rest?: Field[];
  /** The driver named an extra that fits none of our charges, such as a hill fee. */
  open?: true;
  /** The driver gave a final price and said nothing comes on top. It settles every charge named before. */
  final?: true;
  /** Package limits said without a price: "that covers 300 km, 20 a km beyond". */
  limits?: PackageLimits;
}

export type PackageLimits = Pick<Extract<Pricing, { kind: 'flat' }>, 'includedKm' | 'extraPerKm'>;

/** Only lines Farewise itself can say, so the endpoint is not an open text-to-speech service. */
export interface SpeakRequest {
  say: Sayable;
  lang: Lang;
}
