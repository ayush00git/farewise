import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Field, Lang, ListenResponse, QuoteId, QuoteTerms, Sayable, Trip, UnderstandRequest, UnderstandResponse } from '@/contract';
import { applyPatch, counterOffer, emptyTerms, priceRange } from '@/engine';
import { say } from '@/phrases';
import type { ErrorCode } from './strings';
import { CHARGES, editTrip, heardNothing, newTalk, openQuestion, promptFor, removeTerms, takeTurn } from './turn';

export type Phase = 'idle' | 'listening' | 'thinking';

const TRIP: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };
const SAMPLE_TEXT = 'साढ़े आठ हज़ार, सब कुछ included, कोई extra नहीं';

/** Driver A starts filled in so a visitor can go straight to playing Driver B. */
function sampleQuote(): QuoteTerms {
  const included = CHARGES.map((field) => ({ field, value: { kind: 'included' as const }, evidenceText: 'सब कुछ included' }));
  return applyPatch(
    emptyTerms(),
    [{ field: 'pricing', value: { kind: 'flat', amount: 8500 }, evidenceText: 'साढ़े आठ हज़ार' }, ...included],
    { turnId: 'sample', text: SAMPLE_TEXT },
  );
}

const fresh = () => newTalk(TRIP, { A: sampleQuote(), B: emptyTerms() }, true);

class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

async function post(path: string, body: FormData | object): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, body instanceof FormData ? { method: 'POST', body } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('unavailable');
  }
  if (res.ok) return res;
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  const known: ErrorCode[] = ['too_long', 'not_audio', 'busy', 'daily_limit', 'out_of_credits'];
  throw new ApiError(known.find((k) => k === error) ?? 'unavailable');
}

export function useFarewise() {
  const [state, setState] = useState(fresh);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [lang, switchLang] = useState<Lang>('hi-IN');
  const [muted, setMuted] = useState(false);
  const [picked, setPicked] = useState<QuoteId | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [clips, setClips] = useState<Record<string, string>>({});

  const live = useRef({ state, lang, muted });
  useEffect(() => {
    live.current = { state, lang, muted };
  });
  /** Bumped on every new turn or reset, so late replies are ignored. */
  const run = useRef(0);
  const player = useRef<HTMLAudioElement | null>(null);
  /** Bumped whenever playback stops, so a line that was still loading stays silent. */
  const voice = useRef(0);
  /** Lines already spoken, so repeating one costs nothing. */
  const lines = useRef(new Map<string, Promise<string>>());

  const hush = useCallback(() => {
    voice.current++;
    player.current?.pause();
    player.current = null;
  }, []);

  const play = useCallback((src: string, from?: number, to?: number) => {
    hush();
    const audio = new Audio(src);
    player.current = audio;
    if (from !== undefined) audio.currentTime = Math.max(0, from - 0.1);
    if (to !== undefined) audio.ontimeupdate = () => audio.currentTime >= to + 0.15 && audio.pause();
    // Browsers may refuse to play without a tap. The line is on screen either way.
    audio.play().catch(() => {});
  }, [hush]);

  const speak = useCallback(async (line: Sayable) => {
    hush();
    const id = voice.current;
    const { lang } = live.current;
    const key = `${lang}|${say(line, lang)}`;
    let audio = lines.current.get(key);
    if (!audio) {
      audio = post('/api/speak', { say: line, lang }).then(async (res) => URL.createObjectURL(await res.blob()));
      lines.current.set(key, audio);
    }
    try {
      const url = await audio;
      if (voice.current === id) play(url);
    } catch {
      // Speech is a convenience: the same line is already on screen.
      lines.current.delete(key);
    }
  }, [hush, play]);

  const prompt = useMemo(() => promptFor(state), [state]);
  const target: QuoteId =
    prompt.kind === 'ask' || prompt.kind === 'check_value' || prompt.kind === 'need_price' || prompt.kind === 'reprompt'
      ? prompt.quote
      : 'B';
  const speaker = picked ?? target;

  const submit = useCallback(
    async (input: { text: string } | { clip: Blob | null }, quote: QuoteId) => {
      const id = ++run.current;
      const current = () => run.current === id;
      hush();
      setError(null);
      try {
        let said: Pick<ListenResponse, 'text' | 'words'> = { text: 'text' in input ? input.text.trim() : '', words: [] };
        const turnId = `t${id}`;
        if ('clip' in input && input.clip) {
          const { clip } = input;
          setPhase('listening');
          const form = new FormData();
          form.append('audio', clip);
          said = (await (await post('/api/listen', form)).json()) as ListenResponse;
          if (!current()) return;
          setClips((c) => ({ ...c, [turnId]: URL.createObjectURL(clip) }));
        }
        setHeard(said.text || null);
        const before = live.current.state;
        if (!said.text) {
          const next = heardNothing(before, quote);
          setState(next);
          if (!live.current.muted) void speak(next.reprompt!);
          return;
        }

        setPhase('thinking');
        const open = openQuestion(before);
        const question = open?.quote === quote ? open : undefined;
        const req: UnderstandRequest = { quote, text: said.text, words: said.words, question, days: before.trip.days };
        const answer = (await (await post('/api/understand', req)).json()) as UnderstandResponse;
        if (!current()) return;

        const next = takeTurn(before, quote, { turnId, text: said.text }, answer, question);
        setState(next);
        setPicked(null);
        if (!live.current.muted) void speak(promptFor(next));
      } catch (err) {
        if (current()) setError(err instanceof ApiError ? err.code : 'unavailable');
      } finally {
        if (current()) setPhase('idle');
      }
    },
    [hush, speak],
  );

  const setTrip = useCallback((trip: Trip) => {
    hush();
    setState((s) => editTrip(s, trip));
  }, [hush]);

  const remove = useCallback((quote: QuoteId, fields: Field[]) => {
    hush();
    setState((s) => removeTerms(s, quote, fields));
  }, [hush]);

  const reset = useCallback(() => {
    run.current++;
    hush();
    setState(fresh());
    setPhase('idle');
    setError(null);
    setHeard(null);
    setPicked(null);
    setClips((c) => {
      Object.values(c).forEach(URL.revokeObjectURL);
      return {};
    });
  }, [hush]);

  const setLang = useCallback((next: Lang) => {
    hush();
    switchLang(next);
  }, [hush]);

  const toggleMute = useCallback(() => {
    hush();
    setMuted((m) => !m);
  }, [hush]);

  return {
    ...state,
    prompt,
    speaker,
    phase,
    error,
    lang,
    muted,
    heard,
    clips,
    ranges: { A: priceRange(state.trip, state.quotes.A), B: priceRange(state.trip, state.quotes.B) },
    offer: prompt.kind === 'winner' ? counterOffer(state.trip, state.quotes.A, state.quotes.B) : null,
    /** Nothing has been said yet for the driver who is up. */
    opening: prompt.kind === 'need_price',
    setLang,
    setPicked,
    setTrip,
    setError,
    toggleMute,
    submit,
    remove,
    reset,
    speak,
    play,
    hush,
  };
}
