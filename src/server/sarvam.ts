import { SarvamAIClient } from 'sarvamai';
import type { Lang, ListenResponse } from '@/contract';
import { LABEL_PROMPT, LABELS, TERMS_SCHEMA, type LabelledTerm } from './labels';
import { readVerdicts, SECOND_LOOK_PROMPT, SECOND_LOOK_SCHEMA, type Item, type Verdicts } from './second-look';

let shared: SarvamAIClient | undefined;

function sarvam(): SarvamAIClient {
  const apiSubscriptionKey = process.env.SARVAM_API_KEY;
  if (!apiSubscriptionKey) throw new Error('SARVAM_API_KEY is not set');
  return (shared ??= new SarvamAIClient({ apiSubscriptionKey }));
}

/**
 * Names of charges only. On near-silent audio Saaras can echo these hints back, so nothing
 * here may change a fare by itself: no "up down", "one side", "included" or "per day".
 */
const KEYTERMS = ['toll', 'parking', 'driver allowance', 'driver bhatta', 'state tax', 'border tax', 'permit', 'night charge', 'GST', 'kilometre'];

/** Saaras v4: speech to text, keeping Hindi and English mixed as spoken, with word times. */
export async function listen(audio: Blob, filename: string): Promise<ListenResponse> {
  const res = await sarvam().speechToText.transcribe(
    {
      file: new File([audio], filename, { type: audio.type }),
      model: 'saaras:v4',
      mode: 'codemix',
      timestamp_granularity: 'word',
      keyterms: KEYTERMS,
    },
    { timeoutInSeconds: 20, maxRetries: 1 },
  );
  return {
    text: res.transcript.trim(),
    lang: res.language_code ?? null,
    words: (res.words ?? []).flatMap((w) =>
      w.start === undefined || w.end === undefined ? [] : [{ text: w.text, start: w.start, end: w.end }],
    ),
  };
}

/** One structured answer from Sarvam 105B. */
async function ask(system: string, user: string, name: string, schema: object): Promise<Record<string, unknown>> {
  const res = await sarvam().chat.completions(
    {
      model: 'sarvam-105b-conversations',
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.01,
      max_tokens: 900,
      response_format: { type: 'json_schema', json_schema: { name, strict: true, schema: schema as never } },
    },
    { timeoutInSeconds: 15, maxRetries: 1 },
  );
  return JSON.parse(res.choices[0]?.message.content ?? '{}') as Record<string, unknown>;
}

const inContext = (message: string, question: string | null) =>
  `Question: ${question ? JSON.stringify(question) : '(none)'}\nMessage: ${JSON.stringify(message)}`;

/** Names the terms in one message. The result is checked in extract.ts. */
export async function label(message: string, question: string | null): Promise<LabelledTerm[]> {
  const { terms } = await ask(LABEL_PROMPT, inContext(message, question), 'terms', TERMS_SCHEMA);
  if (!Array.isArray(terms)) throw new Error('Sarvam 105B returned no terms list');
  return terms.filter(isLabelledTerm);
}

/** Asks who pays for the charges our own rules could not settle. */
export async function lookAgain(message: string, question: string | null, items: Item[]): Promise<Verdicts> {
  const { answers } = await ask(SECOND_LOOK_PROMPT, `${inContext(message, question)}\nItems: ${items.join(', ')}`, 'answers', SECOND_LOOK_SCHEMA);
  return readVerdicts(message, items, answers);
}

function isLabelledTerm(t: unknown): t is LabelledTerm {
  if (typeof t !== 'object' || t === null) return false;
  const { words, label, number, per } = t as Record<string, unknown>;
  return (
    typeof words === 'string' &&
    (LABELS as readonly unknown[]).includes(label) &&
    (number === null || (typeof number === 'number' && Number.isFinite(number) && number >= 0)) &&
    typeof per === 'string'
  );
}

const VOICES: Record<Lang, string> = {
  'hi-IN': 'kavya_hi_conversational',
  'en-IN': 'simran_en_customer',
};

/** Bulbul v4 Flash: reads a line aloud. Returns MP3 bytes. */
export async function speak(text: string, lang: Lang): Promise<Uint8Array<ArrayBuffer>> {
  const res = await sarvam().textToSpeech.convert(
    {
      text,
      language_code: lang,
      model: 'bulbul:v4-flash',
      speaker: VOICES[lang] as never,
      output_audio_codec: 'mp3',
    },
    { timeoutInSeconds: 15, maxRetries: 1 },
  );
  const audio = res.audios[0];
  if (!audio) throw new Error('Bulbul returned no audio');
  return Uint8Array.from(Buffer.from(audio, 'base64'));
}
