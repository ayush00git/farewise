import type {
  Charge,
  ChargeField,
  Field,
  Pricing,
  TermPatch,
  UnderstandRequest,
  UnderstandResponse,
  ValueCheck,
  Word,
} from '@/contract';
import { figuresIn } from './figures';
import type { LabelledTerm, Per } from './labels';

/**
 * Turns the model's labels into term patches, trusting none of them.
 * A label survives only if the driver's own words support it. Anything doubtful is
 * dropped or sent back as a question, because a missing term costs one question
 * and a wrong one costs the customer money.
 */

const CHARGES: { prefix: string; field: ChargeField; named: RegExp }[] = [
  { prefix: 'driver_allowance', field: 'driverAllowance', named: /driver|ड्राइवर|bh?att?a|भत्त|allowance|\bd\.?a\b/i },
  { prefix: 'toll', field: 'tolls', named: /toll|टोल/i },
  { prefix: 'parking', field: 'parking', named: /parking|पार्किंग/i },
  { prefix: 'state_tax', field: 'stateTax', named: /state|border|permit|स्टेट|बॉर्डर|परमिट|(?<!gst )\btax\b|टैक्स/i },
  { prefix: 'night_charge', field: 'nightCharge', named: /night|raat|नाइट|रात/i },
  { prefix: 'gst', field: 'gst', named: /gst|जीएसटी/i },
];

const NO = '(?:nahi+n?|nai|नहीं|नही|no|not)';
const WORD_NO = new RegExp(`(?<![\\p{L}\\p{M}])${NO}(?![\\p{L}\\p{M}])`, 'iu');
const EVERYTHING =
  /sab ?ku(?:ch|chh)|सब ?कुछ|everything|all[- ]?in(?:clu\w*)?\b|(?:kuch|कुछ|rupa?i?ya|रुपया|paisa|पैसा)\s*(?:bhi|भी)?\s*(?:extra|alag|अलग|एक्स्ट्रा|upar|ऊपर)\s*(?:se|से)?\s*(?:nahi|नहीं)|(?:no|nothing|zero) extra|(?:all|every) (?:other )?(?:costs?|charges?|expenses?)\b|(?:har|हर)\s*(?:cheez|ch?iz|ची\u091c\u093c?|चीज़)/i;
const NOT_EXTRA = new RegExp(
  `(?:extra|alag|अलग|एक्स्ट्रा|upar|ऊपर)\\s*(?:se|से)?\\s*(?:(?:kuch|कुछ|koi|कोई|charge|चार्ज|pais[ae]|पैस[ाे]|kharcha|खर्चा|fee)\\s*){0,2}${NO}|(?:no|nothing) extra`,
  'i',
);
const NOT_INCLUDED = new RegExp(
  `(?:includ\\w*|shamil|शामिल|इन्क्लूड\\w*|mila\\w*|मिला\\w*)\\s*(?:mein|में)?\\s*${NO}|not includ`,
  'i',
);
/** "Sab kuch nahi", "does not cover everything". */
const NOT_EVERYTHING = new RegExp(`(?:sab ?kuch|सब ?कुछ|everything|\\ball)\\s*(?:to|तो)?\\s*${NO}|${NO}\\s+(?:\\w+\\s+)?(?:cover|includ|everything|all\\b)|n['’]t\\s+(?:cover|includ)`, 'i');
/** Words that make a "no" good news: "ek bhi cheez alag nahi", "aur kuch nahi lunga". */
const NOTHING_MORE = /extra|alag|अलग|एक्स्ट्रा|hidden|upar|ऊपर|(?:aur|और)\s+(?:kuch|कुछ)|alawa|अलावा|ek bhi|एक भी|kisi|किसी|koi|कोई|pais[ae]|पैस[ाे]|nothing|\belse\b/i;
/** "Ek bhi cheez alag se charge nahi hogi": the whole sentence says there are no extras. */
const NO_MORE = new RegExp(`(?:ek bhi|एक भी|koi(?: bhi)?|कोई(?: भी)?|kisi|किसी|(?:aur|और) (?:kuch|कुछ))[^.।!?]{0,40}${NO}`, 'i');
const SAB = /\bsab\b|सब/i;
/** "Toll jod ke", "tax samet": already inside the price. */
const ADDED_IN = /(?:jod|jor|mila|मिला|जो(?:\u0921\u093c?|\u095c))\s*(?:ke|kar|कर|के)(?![\p{L}\p{M}])|samet|समेत|sahit|सहित|\bincluding\b/iu;
const SAMET = /samet|समेत|sahit|सहित/i;
/** "Toll chhod kar sab shamil": everything but the named ones. */
const EXCEPT = /except|chh?o(?:d|r)\s*(?:kar|ke)|छो(?:\u0921\u093c?|\u095c)\s*(?:कर|के)|(?:ke|के) (?:alawa|अलावा)|\bsiva|सिवा/i;
/** "I cover the rest", "baaki sab mera". */
const REST_IS_MINE = /\bI(?:['’]ll| will)? (?:cover|pay|handle|include) (?:all )?(?:the )?(?:rest|extras)\b|the rest (?:is|are) (?:included|covered|on me|mine)|(?:baa?ki|बाकी)\s*(?:sab|सब)\s*(?:kuch|कुछ)?\s*(?:mer[ae]|मेर[ाे]|main|मैं|included|shamil|शामिल)/i;
/** Without words like these, "everything included" is the model's idea and not the driver's. */
const SAYS_INCLUDED = /includ|shamil|शामिल|इन्क्लूड|\bincl\b|only extra|package|पैकेज|\bsaa?r[aei]\b|सार[ाेी]|\baa ?ga(?:ya|ye|yi)\b|आ ?ग(?:या|ए|ये|ई|यी)/i;
const saysAll = (words: string) =>
  [EVERYTHING, SAB, NOT_EXTRA, NO_MORE, REST_IS_MINE, ADDED_IN, SAYS_INCLUDED].some((r) => r.test(words)) || OTHER_NO_ONCE.test(words);
/** The driver's next word turns the phrase round: "toll included | nahi hai". It must end the phrase, so "₹18/km, no minimum" is safe. */
const NO_AFTER = /^\s*(?:(?:mein|में|se|से|hai|है|bhi|भी)\s+)?(?:nahi+n?|नहीं|नही|not)\s*(?:hai|hain|है|हैं)?\s*(?:[,.;।!?₹\d]|$)/iu;
const NO_BEFORE = /(?:\bnot|n['’]t|\bnever)\s+(?:\p{L}+\s+){0,3}$/iu;
/** Denials about something else, removed before looking for a "no" that matters. */
const OTHER_NO = new RegExp(`(?:koi|कोई|no|any)?\\s*(?:minimum|मिनिमम)\\s*(?:km|kilomet\\w*|किलोमीटर)?\\s*${NO}|no minimum|\\bno (?:hidden|extra|additional|other|more|further)\\b`, 'gi');
const OTHER_NO_ONCE = /\bno (?:hidden|extra|additional|other|more|further)\b/i;
/** "No night charge", "kuch nahi": there is nothing to pay. */
const NO_CHARGE = /\bno (?:\w+ ){0,2}(?:charge|allowance|tax|toll|parking|gst|fee)s?\b/i;
const NOTHING = /^(?:(?:kuch|कुछ)\s*(?:bhi|भी)?\s*(?:nahi+n?|नहीं)|nothing|zero|free|muft|मुफ़?्त)(?:\s*(?:hai|है|lagega|लगेगा))?$/i;
/** "Wo aap doge": the customer pays it, so it is extra. */
const YOU_PAY = /(?:aap|आप)(?:ko|को)?\s*(?:hi|ही)?\s*(?:do ?ge|de ?ge|denge|dena|bharo|bharna|दोगे|देंगे|देना|भरना)|\byou(?:['’]ll| will| have to| must)? pay/i;
const MONEY = /₹|\brs\b|rup[ae]|रुप[एय]/i;
/** "Not every day", "roz ka nahi": a unit the driver has ruled out. */
const NOT_UNIT = new RegExp(
  `\\b(?:not|no)\\s+(?:for |a |an |per |every |each |by )*(?:the )?(?:day|daily|night|km|kilomet\\w*|trip)s?|(?:per day|daily|har din|roz|हर दिन|प्रतिदिन|रोज़?|din|दिन|per night|raat|रात|per km)\\s*(?:ka|ke|ki|का|के|की)?\\s*(?:hisaab se|हिसाब से)?\\s*${NO}(?![\\p{L}\\p{M}])`,
  'giu',
);
/** "Baad mein batayenge", "book first": not an answer, whatever the model makes of it. */
const PUTS_OFF = /baad (?:mein|me)\b|बाद में|\blater\b|book (?:first|to ka)|pehle book|पहले बुक|dekh(?:te|enge|a jaye)|देखते|देखेंगे|देखा जाए|not sure|\bdepends\b|(?:bata|बता)(?:unga|yenge|enge|ऊँगा|ऊंगा|एँगे|एंगे|येंगे)/i;
/** "Pehle das hazaar bole the": an old price, said only for comparison. */
const PAST = /(?:pehle|पहले).{0,40}(?:bol|बोल|bata|बता|kah|कह|\btha|\bthe\b|था|थे)|\bearlier\b|\bpreviously\b|\bused to\b/i;
const FREE = /free|muft|मुफ़?्त|includ|shamil|शामिल|जितना|jitna|only|sirf|सिर्फ|bas\b|बस/i;
const FARE = /kira+ya|किराया|भाड़ा|bhada|fare|total|टोटल|price|package|पैकेज|quote|daam|दाम|charge for|cost/i;
/** The driver is putting an earlier figure right, not offering a choice. */
const CORRECTS = new RegExp(`(?:^|[\\s,.।])${NO}(?=$|[\\s,.।])|sorry|actually|correction|matlab|मतलब|i mean|galat|गलत|instead|rather`, 'iu');
const PERCENT = /%|per ?cent|प्रतिशत|फ़?ीसदी/i;
/** "7000 up to 400 km", "7000 mein 400 kilometre tak". */
const COVERS = /(?:up ?to|within|till)\s+([\d,]+)\s*(?:km|kilo)|([\d,]+)\s*(?:km|kilomet\w*|किलोमीटर|किमी)\s*(?:tak|तक)/i;
const EXTRA = /extra|alag|अलग|एक्स्ट्रा|as per actual|upar se|ऊपर से/i;
const ONE_SIDE = /one[- ]?side|one[- ]?way|(?:sirf|only|सिर्फ़?|केवल|bas|बस)\s*(?:jaa?ne|जाने|ek|एक|drop|the drop)|ek taraf|एक तरफ/i;
const BOTH_SIDES = /up[- ]?(?:and[- ])?down|both|dono|दोनों|(?:return|वापसी|wapsi|wapas\w*|वापस)\s*(?:ka|का|aane ka|आने का)?\s*(?:bhi|भी)|aa?na[- ]?jaa?na|आना[- ]?जाना/i;
const YES = /\b(?:haa?n|ha+|yes|yeah|ok|okay|done|pakka|sahi|theek|thik|bilkul|correct|right|final)\b|हाँ|हां|पक्का|ठीक|सही|बिल्कुल|बिलकुल|जी/i;
const NEGATIVE = new RegExp(`(?:^|[\\s,.।])${NO}(?:$|[\\s,.।])|lekin|लेकिन|\\bbut\\b|\\bpar\\b|(?:^|\\s)पर(?:\\s|$)`, 'i');

const UNIT: Record<Exclude<Per, 'not_said'>, RegExp> = {
  km: /\bkm\b|\/km|kilo ?met|किलोमीटर|किमी/i,
  day: /\bdin\b|\bday|daily|\broz|दिन|रोज/i,
  night: /night|raat|रात|नाइट/i,
  trip: /trip|poor[aei]|pure|total|ek (?:hi )?baar|once|one[- ]?time|booking|journey|safar|पूरे|पूरा|पूरी|ट्रिप|टोटल|एक (?:ही )?बार|बुकिंग|सफ़?र/i,
};

/** Outside these limits a figure is more likely misheard than meant. */
const PLAUSIBLE = {
  rate: [5, 80],
  flat: [300, 150_000],
  minKm: [0, 1000],
  charge: [0, 10_000],
} as const;

const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[\s।.,!?;:'"“”‘’₹/()-]+/g, ' ')
    .trim();

/** What surrounds the quoted words, to catch a "nahi" the model left out of its quote. */
function around(text: string, words: string): { negated: boolean; cancelled: boolean } {
  const at = text.toLowerCase().indexOf(words.trim().toLowerCase());
  if (at < 0) return { negated: false, cancelled: false };
  const after = text.slice(at + words.trim().length);
  return { negated: NO_AFTER.test(after) || NO_BEFORE.test(text.slice(0, at)), cancelled: NO_AFTER.test(after) };
}

/** Figures that could be money or distance. The "ek" in "ek baar" is not one. */
const amountsIn = (text: string) => figuresIn(text).filter((n) => n >= 10);

const within = (n: number, [min, max]: readonly [number, number]) => n >= min && n <= max;

function locate(evidence: string, words: Word[] | undefined): { start?: number; end?: number } {
  if (!words?.length) return {};
  const target = squash(evidence).split(' ').filter(Boolean);
  const said = words.map((w) => squash(w.text));
  for (let i = 0; i < said.length; i++) {
    let joined = '';
    for (let j = i; j < said.length; j++) {
      joined = squash(`${joined} ${said[j]}`);
      if (joined === target.join(' ')) return { start: words[i]!.start, end: words[j]!.end };
      if (joined.length > evidence.length + 8) break;
    }
  }
  return {};
}

export function toPatches(terms: LabelledTerm[], req: UnderstandRequest): UnderstandResponse {
  const { text, question } = req;
  const said = squash(text);
  const found = new Map<Field, TermPatch>();
  const checks: ValueCheck[] = [];

  const supported = terms.filter((t) => squash(t.words) && said.includes(squash(t.words)));
  const asked = question?.kind === 'ask' ? question : undefined;

  const evidence = (t: LabelledTerm) => ({ evidenceText: t.words.trim(), ...locate(t.words, req.words) });

  const put = (patch: TermPatch) => {
    found.set(patch.field, patch);
  };

  /** Puts the patch, or holds it back until the driver confirms the figure. */
  const putFigure = (patch: TermPatch, amount: number, plausible: boolean, t: LabelledTerm) => {
    const own = figuresIn(t.words);
    const heard =
      own.includes(amount) ||
      // Figures elsewhere in the message only count when the quoted words hold none.
      (own.length === 0 && figuresIn(text).includes(amount)) ||
      (question !== undefined && 'amount' in question && question.amount === amount);
    // "18 nahi, 16": a figure taken back in the next word is not the price.
    if (around(text, t.words).cancelled) return;
    if (heard && plausible) return put(patch);
    // Digits were spoken, but not these ones: the model made the figure up.
    // "Saadhe aath mein" for 8,500 is common shorthand, so that is read back instead.
    if (!heard && own.length > 0 && !(patch.field === 'pricing' && own.some((f) => f < 100 && f * 1000 === amount))) return;
    checks.push({ kind: 'check_value', quote: req.quote, field: patch.field, amount, patch });
  };

  const putMinimum = (km: number, t: LabelledTerm) => {
    // "300, poori trip ka": in a reply to this very question the unit may sit apart from the figure.
    const where = (supported.length === 1 || asked?.question === 'minKm' ? text : t.words).replace(NOT_UNIT, ' ');
    const per = UNIT.day.test(where) ? 'day' : UNIT.trip.test(where) ? 'trip' : null;
    const patch: TermPatch = { field: 'minKm', value: { km, per: per ?? 'day' }, ...evidence(t) };
    // Per day is the trade norm, but over several days a wrong guess could flip the winner: ask.
    if (!per && (req.days ?? 1) > 1) checks.push({ kind: 'check_value', quote: req.quote, field: 'minKm', amount: km, patch });
    else putFigure(patch, km, within(km, PLAUSIBLE.minKm), t);
  };

  const unitOf = (t: LabelledTerm, fallback: 'unclear' | 'night'): Extract<Charge, { kind: 'amount' }>['per'] => {
    // With one figure in the whole message, a unit anywhere belongs to it.
    const where = (supported.length === 1 || new Set(amountsIn(text)).size === 1 ? text : t.words).replace(NOT_UNIT, ' ');
    // "Day" and "night" outrank "trip": "total 400 per day" is a daily charge.
    for (const per of ['day', 'night', 'km', 'trip'] as const) if (UNIT[per].test(where)) return per;
    return fallback;
  };

  // A yes to "Rs 1 crore per km, really?" releases the figure that was held back.
  if (question?.kind === 'check_value' && question.patch && YES.test(text) && !NEGATIVE.test(text) && !figuresIn(text).length) {
    return { patches: [question.patch], checks: [], offTopic: false };
  }

  const flat: { amount?: LabelledTerm; km?: number; perKm?: number } = {};
  let refused = false;
  let agreed: LabelledTerm | undefined;
  /** The driver named an extra that fits none of our charges. */
  let unplaced = false;

  // "Pehle 20 kaha tha, ab 19": the figure after the old one is the new price.
  const isOld = (t: LabelledTerm) => {
    const own = figuresIn(t.words);
    return PAST.test(t.words) && !(own.length > 1 && own.at(-1) === t.number);
  };

  // Two prices in one breath, "11,800 or 15,600", is a choice, not a quote. Neither may be used.
  const prices = supported.filter((t) => (t.label === 'flat_price' || t.label === 'rate_per_km') && t.number !== null && !isOld(t) && !around(text, t.words).cancelled);
  const choice = new Set(prices.map((t) => `${t.label}${t.number}`)).size > 1 && !CORRECTS.test(text.replace(OTHER_NO, ' ')) && !prices.some((t) => t.label === 'rate_per_km' && prices.some((x) => x.label === 'flat_price'));

  for (const t of supported) {
    const n = t.number;
    switch (t.label) {
      case 'rate_per_km':
        if (n !== null && prices.includes(t) && !choice) putFigure({ field: 'pricing', value: { kind: 'per_km', rate: n }, ...evidence(t) }, n, within(n, PLAUSIBLE.rate), t);
        break;
      case 'flat_price':
        if (prices.includes(t) && !choice) flat.amount = t;
        break;
      case 'flat_covers_km':
        if (n !== null && figuresIn(text).includes(n)) flat.km = n;
        break;
      case 'flat_extra_per_km':
        if (n !== null && figuresIn(text).includes(n)) flat.perKm = n;
        break;
      case 'min_km':
        if (n !== null) putMinimum(n, t);
        break;
      case 'no_min_km':
        put({ field: 'minKm', value: { km: 0, per: 'trip' }, ...evidence(t) });
        break;
      case 'return_is_charged':
        if (PUTS_OFF.test(t.words)) refused = true;
        else if (!ONE_SIDE.test(t.words) || BOTH_SIDES.test(t.words)) put({ field: 'returnBilled', value: true, ...evidence(t) });
        break;
      case 'return_not_charged':
        if (PUTS_OFF.test(t.words)) refused = true;
        else if (ONE_SIDE.test(t.words) || (!BOTH_SIDES.test(t.words) && (WORD_NO.test(text) || FREE.test(t.words)))) {
          put({ field: 'returnBilled', value: false, ...evidence(t) });
        }
        break;
      case 'agrees_to_total':
        agreed = t;
        break;
      case 'refuses_to_answer':
        refused = true;
        break;
      case 'everything_included':
        break;
      default: {
        const labelled = CHARGES.find((x) => t.label.startsWith(x.prefix));
        if (!labelled || REST_IS_MINE.test(t.words)) break;
        // The driver's words decide which charge it is: "border permit 920" is state tax even if labelled toll.
        const c = labelled.named.test(t.words)
          ? labelled
          : (CHARGES.find((x) => x.named.test(t.words)) ?? (labelled.named.test(text) || asked?.question === labelled.field ? labelled : undefined));
        if (!c) {
          // "300 kilometre har din" is no charge at all. "Hill charge 500 alag" is one we have no place for.
          if (EXTRA.test(t.words) && !NOT_EXTRA.test(t.words)) unplaced = true;
          break;
        }
        const kind = t.label.slice(labelled.prefix.length + 1);
        if (kind === 'extra_amount' && n !== null && !PERCENT.test(t.words)) {
          const per = unitOf(t, c.field === 'nightCharge' ? 'night' : 'unclear');
          putFigure({ field: c.field, value: { kind: 'amount', amount: n, per }, ...evidence(t) }, n, within(n, PLAUSIBLE.charge), t);
          break;
        }
        const { negated } = around(text, t.words);
        const value = includedOrExtra(negated ? `${t.words} nahi` : t.words, kind === 'included');
        // "Toll and parking extra": the model often labels only the first item named.
        const alsoNamed = CHARGES.filter((x) => x.field !== c.field && x.named.test(t.words));
        for (const x of [c, ...alsoNamed]) {
          const own = supported.some((s) => s !== t && s.label.startsWith(x.prefix));
          if (x === c || !own) put({ field: x.field, value, ...evidence(t) });
        }
      }
    }
  }

  const charge = CHARGES.find((c) => c.field === asked?.question);
  if (charge) {
    const patch = found.get(charge.field);
    const value = patch && 'value' in patch ? (patch.value as Charge) : undefined;
    // "₹270 toll ka, poori trip ka kul ₹270" is the toll twice, not a new price.
    if (value?.kind === 'amount' && value.amount === flat.amount?.number) flat.amount = undefined;
    // "₹420 per day or for the trip?" "Har din ke." The amount is the one we asked about.
    const per = (['day', 'night', 'km', 'trip'] as const).find((u) => UNIT[u].test(text.replace(NOT_UNIT, ' ')));
    if (asked?.amount !== undefined && per && !amountsIn(text).length && value?.kind !== 'included') {
      put({ field: charge.field, value: { kind: 'amount', amount: asked.amount, per }, evidenceText: text.trim() });
    }
  }

  // "₹8,800, sab kuch included" often comes back as one label holding both facts.
  const priced = flat.amount || choice || found.has('pricing') || checks.some((c) => c.field === 'pricing');
  if (!priced) {
    const whole = supported.find((t) => t.label === 'everything_included' && t.number !== null && t.number >= PLAUSIBLE.flat[0] && !UNIT.km.test(t.words));
    const total = agreed && (!asked || asked.question === 'pricing') && (SAB.test(agreed.words) || EVERYTHING.test(agreed.words)) && agreed.number !== null && agreed.number >= PLAUSIBLE.flat[0] ? agreed : undefined;
    if (whole ?? total) flat.amount = whole ?? total;
    else if (!asked || asked.question === 'pricing') {
      // "Chaar din ka kiraya 17,250": one large figure, called a fare, that nothing else has claimed.
      const large = [...new Set(figuresIn(text).filter((n) => n >= 1000))];
      const claimed = [...found.values()].some((x) => 'value' in x && typeof x.value === 'object' && Object.values(x.value).includes(large[0]!));
      const t = supported.find((x) => x.number === large[0]) ?? { words: text.trim(), label: 'flat_price' as const, number: large[0]!, per: 'trip' as const };
      if (large.length === 1 && !claimed && !UNIT.km.test(t.words) && (FARE.test(text) || EVERYTHING.test(text))) flat.amount = { ...t, number: large[0]! };
    }
  }

  // A lone figure in reply to "what is the minimum?" is the minimum, whatever the model called it.
  const figures = figuresIn(text);
  const settled = found.has('minKm') || found.has('pricing') || flat.amount || checks.length > 0;
  if (asked?.question === 'minKm' && !settled && figures.length === 1 && figures[0]! >= 50 && !MONEY.test(text)) {
    putMinimum(figures[0]!, { words: text.trim(), label: 'min_km', number: figures[0]!, per: 'not_said' });
  }

  // The same for a charge we asked about: "around 600 total", "kuch nahi", "wo aap doge".
  if (charge && !found.size && !flat.amount && !checks.length) {
    const t: LabelledTerm = { words: text.trim(), label: 'refuses_to_answer', number: null, per: 'not_said' };
    const figure = figures.length === 1 && !PERCENT.test(text) ? figures[0]! : null;
    if (YOU_PAY.test(text) && figure === null) put({ field: charge.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
    else if (NOTHING.test(said)) put({ field: charge.field, value: { kind: 'included' }, ...evidence(t) });
    else if (figure !== null && figure > 0 && !refused) {
      const per = (['day', 'night', 'km', 'trip'] as const).find((u) => UNIT[u].test(text.replace(NOT_UNIT, ' '))) ?? (charge.field === 'nightCharge' ? 'night' : 'unclear');
      putFigure({ field: charge.field, value: { kind: 'amount', amount: figure, per }, ...evidence(t) }, figure, within(figure, PLAUSIBLE.charge), t);
    }
  }

  if (flat.amount) {
    const amount = flat.amount.number!;
    const covers = COVERS.exec(text);
    if (flat.km === undefined && covers) flat.km = Number((covers[1] ?? covers[2])!.replace(/,/g, ''));
    const value: Pricing = {
      kind: 'flat',
      amount,
      ...(flat.km !== undefined && { includedKm: flat.km }),
      ...(flat.perKm !== undefined && { extraPerKm: flat.perKm }),
    };
    putFigure({ field: 'pricing', value, ...evidence(flat.amount) }, amount, within(amount, PLAUSIBLE.flat), flat.amount);
  }

  const blanket = supported.filter((t) => {
    if (t.label === 'everything_included') return saysAll(t.words);
    if (REST_IS_MINE.test(t.words)) return true;
    // "Sab jod kar 9,260" is a price and an "everything included" at once.
    return t === flat.amount && SAB.test(t.words) && ADDED_IN.test(t.words) && !CHARGES.some((c) => c.named.test(t.words));
  });
  // An extra was mentioned that no term holds, so "everything included" cannot be taken at its word.
  const isExtra = (x: TermPatch) => 'value' in x && typeof x.value === 'object' && 'kind' in x.value && (x.value.kind === 'amount' || x.value.kind === 'extra_unstated');
  const beyondPackage = supported.filter((t) => t.label === 'flat_extra_per_km' && !CHARGES.some((c) => c.named.test(t.words)));
  const noStrings = beyondPackage
    .reduce((rest, t) => rest.replace(t.words, ' '), text)
    .replace(new RegExp(NOT_EXTRA.source, 'gi'), ' ')
    .replace(new RegExp(REST_IS_MINE.source, 'gi'), ' ')
    .replace(OTHER_NO, ' ');
  if (blanket.length && flat.perKm === undefined && EXTRA.test(noStrings) && !NO_MORE.test(text) && ![...found.values()].some(isExtra) && !blanket.some((t) => EXCEPT.test(t.words))) {
    unplaced = true;
  }

  for (const t of blanket) {
    if (unplaced) break;
    const named = CHARGES.filter((c) => c.named.test(t.words));
    // "Toll aur driver sab mila ke" covers those two. "Sab kuch included" and "tax samet sab" cover everything.
    const all = !named.length || EVERYTHING.test(t.words) || REST_IS_MINE.test(t.words) || (SAB.test(t.words) && (EXCEPT.test(t.words) || SAMET.test(t.words)));
    const goodNews = NOTHING_MORE.test(t.words) || NOT_EXTRA.test(t.words);
    const denied = WORD_NO.test(t.words.replace(OTHER_NO, ' ')) || around(text, t.words).negated;
    if (NOT_INCLUDED.test(t.words) || NOT_EVERYTHING.test(t.words) || (denied && !goodNews)) continue;
    if (EXCEPT.test(t.words)) for (const c of named) if (!found.has(c.field)) put({ field: c.field, value: { kind: 'extra_unstated' }, ...evidence(t) });
    for (const c of all ? CHARGES : named) if (!found.has(c.field)) put({ field: c.field, value: { kind: 'included' }, ...evidence(t) });
  }
  if (unplaced) for (const c of CHARGES) if (!found.has(c.field)) put({ field: c.field, clear: true, evidenceText: '' } as TermPatch);

  // A yes only settles the total if it comes with no strings: "yes, plus 700 toll" is a no.
  if (agreed && asked?.question === 'confirm_total' && asked.proposedTotal !== undefined) {
    const total = asked.proposedTotal;
    const strings =
      [...found.values()].some((x) => !('value' in x) || typeof x.value !== 'object' || !('kind' in x.value) || x.value.kind !== 'included') ||
      checks.length > 0 || unplaced || EXTRA.test(noStrings) || YOU_PAY.test(noStrings) || figuresIn(text).some((n) => n !== total && n >= 50);
    if (!strings && YES.test(text) && !NEGATIVE.test(noStrings)) put({ field: 'confirmedTotal', value: total, ...evidence(agreed) });
  }

  if (refused && !found.size && !checks.length && asked) {
    const field: Field | null =
      asked.question === 'confirm_total' ? 'confirmedTotal' : asked.question === 'what_extra' ? null : asked.question;
    if (field) put({ field, refused: true, evidenceText: text.trim() } as TermPatch);
  }

  const patches = [...found.values()];
  return { patches, checks, offTopic: !patches.length && !checks.length && !refused && !(asked && NEGATIVE.test(text)) };
}

function includedOrExtra(words: string, modelSaysIncluded: boolean): Charge {
  if (NOT_EXTRA.test(words) || NO_CHARGE.test(words)) return { kind: 'included' };
  if (NOT_INCLUDED.test(words) || EXTRA.test(words)) return { kind: 'extra_unstated' };
  if (ADDED_IN.test(words)) return { kind: 'included' };
  return modelSaysIncluded ? { kind: 'included' } : { kind: 'extra_unstated' };
}
