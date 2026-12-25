import { figuresIn } from './figures';

/**
 * A second, narrower question for Sarvam 105B, asked only when our own rules cannot tell
 * whether a charge is inside the price. Drivers have endless ways of saying "sab included".
 */
export const ITEMS = ['toll', 'driver_allowance', 'parking', 'state_tax', 'night_charge', 'gst', 'return_trip', 'everything_else'] as const;
export type Item = (typeof ITEMS)[number];
export type Verdict = 'included' | 'extra' | 'not_said';
export type Verdicts = Partial<Record<Item, Verdict>>;

export const SECOND_LOOK_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          item: { type: 'string', enum: [...ITEMS] },
          words: { type: 'string' },
          answer: { type: 'string', enum: ['included', 'extra', 'not_said'] },
        },
        required: ['item', 'words', 'answer'],
        additionalProperties: false,
      },
    },
  },
  required: ['answers'],
  additionalProperties: false,
};

export const SECOND_LOOK_PROMPT = `An Indian outstation cab driver quoted a price. For each item listed, decide from his latest message who pays for it.
words: the part of his message that says who pays, copied exactly. Never empty when the answer is included or extra. Empty when it is not_said. A price, a distance or "for the whole trip" does not say who pays.
answer:
included: he says it is already inside his price, he pays it himself, or the customer owes nothing more.
extra: he says the customer pays it on top, or that it is not covered.
not_said: he does not say, only gives a price, postpones it, or is unclear.
everything_else means all charges he does not name separately. It is included only if he clearly says that everything is covered or added in ("sab mila ke", "saare kharche jod ke", "after all charges"), or that nothing more is to be paid.
return_trip means the empty drive back after the drop: included if he does not charge for it, extra if he does.
Answer once for each listed item and for no others.

Example. Message: "Toll hamari taraf se, parking aap dekh lena." Items: toll, parking, everything_else
{"answers":[{"item":"toll","words":"Toll hamari taraf se","answer":"included"},{"item":"parking","words":"parking aap dekh lena","answer":"extra"},{"item":"everything_else","words":"","answer":"not_said"}]}
Example. Message: "600 rupaye, poore tour ke." Items: everything_else
{"answers":[{"item":"everything_else","words":"","answer":"not_said"}]}
Example. Message: "Is rate mein jo bhi kharcha aata hai sab aa gaya, bas toll nahi." Items: toll, everything_else
{"answers":[{"item":"toll","words":"bas toll nahi","answer":"extra"},{"item":"everything_else","words":"jo bhi kharcha aata hai sab aa gaya","answer":"included"}]}
Example. Message: "Sab jod ke 9,200 lagenge aapke." Items: everything_else
{"answers":[{"item":"everything_else","words":"Sab jod ke","answer":"included"}]}
Example. Message: "Driver ka 300 roz, uske baad ek rupaya bhi nahi." Items: everything_else
{"answers":[{"item":"everything_else","words":"uske baad ek rupaya bhi nahi","answer":"included"}]}
Example. Message: "Parking aur toll sab mila ke 6,000." Items: everything_else. Here "sab" means only the two he named.
{"answers":[{"item":"everything_else","words":"","answer":"not_said"}]}
Example. Message: "Gaadi ka 7000, uske upar ka kharcha customer ka." Items: everything_else
{"answers":[{"item":"everything_else","words":"uske upar ka kharcha customer ka","answer":"extra"}]}`;

const squash = (s: string) => s.toLowerCase().normalize('NFC').replace(/[\s।.,!?;:'"“”‘’₹/()-]+/g, ' ').trim();
/** Words that only state a price or a trip. */
const PRICE_TALK = new Set(
  ('sau hazaar hazar hajar lakh hundred thousand सौ हज़ार हजार लाख rs rupee rupees rupaye rupaya rupya rupye रुपये रुपए रुपया total kul कुल टोटल poora poori poore pura puri pure पूरा पूरी पूरे full whole entire trip tour booking journey ट्रिप टूर बुकिंग ' +
    'ka ke ki ko mein me के का की को में for the a in of is it hai है hoga होगा lagega lagenge लगेगा लगेंगे final fix fixed फाइनल km kilometre kilometer किलोमीटर per flat price rate fare रेट')
    .split(' ')
    .map((w) => w.normalize('NFC')),
);
/** "Baaki sab aapka", "aapko dena hai": the customer is the one paying. "Aapka poora kharcha baith gaya" is not that. */
export const CUSTOMER_PAYS =
  /(?<!(?:gaya|gayi|gaye|गया|गई|गए)\s+)(?:\baap(?:ka|ke|ki|ko)?|आप(?:का|के|की|को)?|\bcustomer(?: ka)?|\bparty(?: ka)?|ग्राहक(?: का)?)\s*(?:hi|ही)?\s*(?:$|[,.;।!?]|(?:hai|hoga|rahega|de|do|bhar|lag|pay|है|होगा|रहेगा|दे|दो|भर|लग)(?:[a-z]*|[\p{L}\p{M}]*)(?:\s|$|[,.;।!?]))|\byou(?:['’]ll| will| have to| must)? (?:pay|take care)|\byours\b|\byour (?:side|end|account|pocket|cost|expense)\b|\bon you\b/iu;
/** "For all three days" counts days. It does not say that all is covered. */
const COUNTED = /\ball (?:of )?(?:the )?(?:\w+ )?(?:days?|nights?|way|trip)\b|\ball in all\b/gi;
/** "Sab mila ke aapka 9,200": yours is the total, not the charges. */
const ADDED_UP = /\bbaith ?g|बैठ|ho ja|हो जा|\bmila|\bjod|samet|nipat|includ|shamil|cover|\baa ?ga|मिला|जोड़|शामिल|समेत|आ ?ग[यए]/iu;
const NOT_OWED = /nahi|नहीं|\bno\b|\bnot\b|n['’]t|nothing|zero/i;

/** Words that may be saying "all of it is covered". Without one of these, no answer can cover everything. */
export const MAY_COVER_ALL =
  /\bsab|सब|सभी|\bsaa?r[aei]\b|सार[ाेी]|(?<!all in )\ball\b(?! in all)|ऑल|every|nothing|\blot\b|\bno (?:other|more|further)\b|kuch|कुछ|baa?ki|बाकी|bach[ae]|बच[ाे]|\brest\b|remaining|\bmila|मिला|\bjod|जो(?:\u0921\u093c?|\u095c)|khar?ch|ख\u093c?र्च|expenses|charges|poora|पूरा|(?:paisa|rupa?i?ya|पैसा|रुपया)\s*(?:bhi|aur|extra|भी|और)/iu;
const BILLS_RETURN = /lag|charge|pay|\bde(?:na|nge|ni)|extra|alag|both|dono|bhi|double|लग|देन|देंगे|दोनों|अलग|भी|चार्ज|डबल/i;

/** Accepts "included" only with the driver's own words behind it, and not on a bare price. */
export function readVerdicts(message: string, items: Item[], answers: unknown): Verdicts {
  const verdicts: Verdicts = {};
  if (!Array.isArray(answers)) return verdicts;
  for (const a of answers as { item: Item; words: string; answer: Verdict }[]) {
    if (!items.includes(a.item) || verdicts[a.item]) continue;
    const words = squash(String(a.words ?? ''));
    // "Return charge?" asks. It does not answer.
    const asks = message.split(/(?<=[.।!?])\s/).some((x) => x.trim().endsWith('?') && (squash(x).endsWith(words) || squash(x.split(',').at(-1)!).includes(words)));
    const quoted = words !== '' && squash(message).includes(words) && !asks;
    const more = words.replace(COUNTED, ' ').split(' ').filter(Boolean).filter((w) => !PRICE_TALK.has(w) && figuresIn(w).length === 0);
    const customerPays = CUSTOMER_PAYS.test(words) && !NOT_OWED.test(words) && !ADDED_UP.test(words);
    const proven = quoted && more.length > 0 && !customerPays && (a.item !== 'everything_else' || MAY_COVER_ALL.test(words.replace(COUNTED, ' ')));
    // An unproven extra only leads to a question, but a billed return raises the fare straight away.
    const billed = a.answer !== 'extra' || a.item !== 'return_trip' || (quoted && BILLS_RETURN.test(words));
    verdicts[a.item] = !billed || (a.answer === 'included' && !proven) ? 'not_said' : a.answer;
  }
  return verdicts;
}
