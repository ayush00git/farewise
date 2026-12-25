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
words: the part of his message that says who pays, copied exactly. Empty if no part does. A price, a distance or "for the whole trip" does not say who pays.
answer:
included: he says it is already inside his price, he pays it himself, or the customer owes nothing more.
extra: he says the customer pays it on top, or that it is not covered.
not_said: he does not say, only gives a price, postpones it, or is unclear.
everything_else means all charges he does not name separately. It is included only if he clearly says that everything, or nothing more to pay, is covered.
return_trip means the empty drive back after the drop: included if he does not charge for it, extra if he does.
Answer once for each listed item and for no others.

Example. Message: "Toll hamari taraf se, parking aap dekh lena." Items: toll, parking, everything_else
{"answers":[{"item":"toll","words":"Toll hamari taraf se","answer":"included"},{"item":"parking","words":"parking aap dekh lena","answer":"extra"},{"item":"everything_else","words":"","answer":"not_said"}]}
Example. Message: "600 rupaye, poore tour ke." Items: everything_else
{"answers":[{"item":"everything_else","words":"","answer":"not_said"}]}
Example. Message: "Is rate mein jo bhi kharcha aata hai sab aa gaya, bas toll nahi." Items: toll, everything_else
{"answers":[{"item":"toll","words":"bas toll nahi","answer":"extra"},{"item":"everything_else","words":"jo bhi kharcha aata hai sab aa gaya","answer":"included"}]}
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
/** The customer is the one paying. */
const CUSTOMER = /\b(?:aap(?:ka|ke|ki|ko)?|customer|you|your|party)\b|आप(?:का|के|की|को)?(?![\p{L}\p{M}])|ग्राहक/iu;
const NOT_OWED = /nahi|नहीं|\bno\b|\bnot\b|n['’]t|nothing|zero/i;

/** Accepts "included" only with the driver's own words behind it, and not on a bare price. */
export function readVerdicts(message: string, items: Item[], answers: unknown): Verdicts {
  const verdicts: Verdicts = {};
  if (!Array.isArray(answers)) return verdicts;
  for (const a of answers as { item: Item; words: string; answer: Verdict }[]) {
    if (!items.includes(a.item) || verdicts[a.item]) continue;
    const words = squash(String(a.words ?? ''));
    const quoted = words !== '' && squash(message).includes(words);
    const more = words.split(' ').filter((w) => !PRICE_TALK.has(w) && figuresIn(w).length === 0);
    const customerPays = CUSTOMER.test(words) && !NOT_OWED.test(words);
    const proven = quoted && more.length > 0 && !customerPays;
    // An unproven extra only leads to a question, but a billed return raises the fare straight away.
    const needsProof = a.answer === 'included' || (a.answer === 'extra' && a.item === 'return_trip');
    verdicts[a.item] = needsProof && !(a.answer === 'extra' ? quoted : proven) ? 'not_said' : a.answer;
  }
  return verdicts;
}
