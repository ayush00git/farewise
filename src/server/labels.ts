/** The vocabulary Sarvam 105B may use to describe what a driver said. */
const charge = <T extends string>(name: T) =>
  [`${name}_included`, `${name}_extra_amount`, `${name}_extra_unstated`] as const;

export const LABELS = [
  'rate_per_km',
  'flat_price',
  'flat_covers_km',
  'flat_extra_per_km',
  'min_km',
  'no_min_km',
  'return_is_charged',
  'return_not_charged',
  ...charge('driver_allowance'),
  ...charge('toll'),
  ...charge('parking'),
  ...charge('state_tax'),
  ...charge('night_charge'),
  ...charge('gst'),
  'everything_included',
  'agrees_to_total',
  'refuses_to_answer',
] as const;

export type Label = (typeof LABELS)[number];
export type Per = 'km' | 'day' | 'night' | 'trip' | 'not_said';

export interface LabelledTerm {
  words: string;
  label: Label;
  number: number | null;
  per: Per;
}

export const TERMS_SCHEMA = {
  type: 'object',
  properties: {
    terms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          words: { type: 'string' },
          label: { type: 'string', enum: [...LABELS] },
          number: { type: ['number', 'null'] },
          per: { type: 'string', enum: ['km', 'day', 'night', 'trip', 'not_said'] },
        },
        required: ['words', 'label', 'number', 'per'],
        additionalProperties: false,
      },
    },
  },
  required: ['terms'],
  additionalProperties: false,
};

export const LABEL_PROMPT = `You label what an Indian outstation cab driver just said. Hindi, English or Hinglish. Output only terms he actually said in his latest message; most messages contain one to four. Do not list terms he did not mention. Never calculate.
words: copied exactly, character for character, from his latest message.
number: the figure he said, or null. per: the unit he said, or not_said.
Labels: rate_per_km; flat_price (whole trip); flat_covers_km (kilometres a flat price covers); flat_extra_per_km (rupees per km beyond that); min_km (minimum billed kilometres); no_min_km; return_is_charged (the empty return is billed: "aana-jaana dono", "up-down", "return bhi"); return_not_charged ("sirf jaane ka", "one side"); X_included; X_extra_amount (extra, figure given); X_extra_unstated (extra or "included nahi", no figure); everything_included ("sab kuch included", "ek rupaya extra nahi"); agrees_to_total (says yes to the agent's total); refuses_to_answer (will not say, or says later).
If he corrects himself, output only the corrected figure. Use the agent's question to understand a short reply.

Example. Question: (none). Message: "15 rupaye km, driver ke 400 roz, toll alag"
{"terms":[{"words":"15 rupaye km","label":"rate_per_km","number":15,"per":"km"},{"words":"driver ke 400 roz","label":"driver_allowance_extra_amount","number":400,"per":"day"},{"words":"toll alag","label":"toll_extra_unstated","number":null,"per":"not_said"}]}
Example. Question: (none). Message: "₹17/km, toll और parking अलग से, night का 250"
{"terms":[{"words":"₹17/km","label":"rate_per_km","number":17,"per":"km"},{"words":"toll और parking अलग से","label":"toll_extra_unstated","number":null,"per":"not_said"},{"words":"toll और parking अलग से","label":"parking_extra_unstated","number":null,"per":"not_said"},{"words":"night का 250","label":"night_charge_extra_amount","number":250,"per":"not_said"}]}
Example. Question: "Driver allowance ₹300 poore trip ka hai ya har din ka?" Message: "har din"
{"terms":[{"words":"har din","label":"driver_allowance_extra_amount","number":300,"per":"day"}]}
Example. Question: "Toh total ₹5,000. Pakka?" Message: "haan ji done"
{"terms":[{"words":"haan ji done","label":"agrees_to_total","number":null,"per":"trip"}]}
Example. Question: "Toh total ₹5,000. Pakka?" Message: "nahi, parking alag"
{"terms":[{"words":"parking alag","label":"parking_extra_unstated","number":null,"per":"not_said"}]}
Example. Question: "Toll included hai?" Message: "haan"
{"terms":[{"words":"haan","label":"toll_included","number":null,"per":"not_said"}]}
Example. Question: (none). Message: "7000 mein 300 kilometre tak, uske baad 14 rupaye kilometre"
{"terms":[{"words":"7000 mein","label":"flat_price","number":7000,"per":"trip"},{"words":"300 kilometre tak","label":"flat_covers_km","number":300,"per":"trip"},{"words":"uske baad 14 rupaye kilometre","label":"flat_extra_per_km","number":14,"per":"km"}]}
Example. Message: "Hello, kaun bol raha hai?"
{"terms":[]}`;
