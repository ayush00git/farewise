import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Asked, Field, Lang, ListenResponse, Question, QuoteId, QuoteTerms, Reprompt, Sayable, TermPatch, Trip,
  UnderstandRequest, UnderstandResponse, ValueCheck,
} from '@/contract';
import { applyPatch, counterOffer, decide, emptyTerms, priceRange } from '@/engine';
import { retrip } from './retrip';
import type { ErrorCode } from './strings';

export type Phase = 'idle' | 'listening' | 'thinking';
type Quotes = Record<QuoteId, QuoteTerms>;

interface State {
  trip: Trip;
  quotes: Quotes;
  asked: Asked;
  /** An unusual figure waiting for a yes. */
  check: ValueCheck | null;
  reprompt: Reprompt | null;
  /** Unclear answers in a row to the same question. */
  misses: number;
  sample: boolean;
}

const TRIP: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };
const SAMPLE_TEXT = 'साढ़े आठ हज़ार, सब कुछ included, कोई extra नहीं';

/** Driver A starts filled in so a visitor can go straight to playing Driver B. */
function sampleQuote(): QuoteTerms {
  const included = (['driverAllowance', 'tolls', 'parking', 'stateTax', 'nightCharge', 'gst'] as const).map((field) => ({
    field,
    value: { kind: 'included' as const },
    evidenceText: 'सब कुछ included',
  }));
  return applyPatch(
    emptyTerms(),
    [{ field: 'pricing', value: { kind: 'flat', amount: 8500 }, evidenceText: 'साढ़े आठ हज़ार' }, ...included],
    { turnId: 'sample', text: SAMPLE_TEXT },
  );
}

const fresh = (): State => ({
  trip: TRIP,
  quotes: { A: sampleQuote(), B: emptyTerms() },
  asked: [],
  check: null,
  reprompt: null,
  misses: 0,
  sample: true,
});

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
  const known: ErrorCode[] = ['too_long', 'not_audio', 'busy', 'out_of_credits'];
  throw new ApiError(known.find((k) => k === error) ?? 'unavailable');
}

function promptFor(s: State): Sayable {
  return s.check ?? s.reprompt ?? decide(s.trip, s.quotes.A, s.quotes.B, s.asked);
}

/** What the driver is being asked right now, if anything. */
function openQuestion(s: State): Question | ValueCheck | undefined {
  if (s.check) return s.check;
  const d = decide(s.trip, s.quotes.A, s.quotes.B, s.asked);
  return d.kind === 'ask' ? d : undefined;
}

export function useFarewise() {
  const [state, setState] = useState(fresh);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [lang, setLang] = useState<Lang>('hi-IN');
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

  const hush = useCallback(() => {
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

  const speak = useCallback(async (say: Sayable) => {
    const id = run.current;
    try {
      const res = await post('/api/speak', { say, lang: live.current.lang });
      const url = URL.createObjectURL(await res.blob());
      if (run.current === id) play(url);
    } catch {
      // Speech is a convenience: the same line is already on screen.
    }
  }, [play]);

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
          const reprompt: Reprompt = { kind: 'reprompt', quote, reason: 'no_speech' };
          setState({ ...before, reprompt });
          if (!live.current.muted) void speak(reprompt);
          return;
        }

        setPhase('thinking');
        const open = openQuestion(before);
        const question = open?.quote === quote ? open : undefined;
        const req: UnderstandRequest = { quote, text: said.text, words: said.words, question, days: before.trip.days };
        const { patches, checks, offTopic } = (await (await post('/api/understand', req)).json()) as UnderstandResponse;
        if (!current()) return;

        const answered = question?.kind === 'ask' ? question : undefined;
        const unclear = offTopic && question?.kind !== 'check_value';
        // Ask an unclear question once more, then move on rather than nag.
        const giveUp = unclear && answered !== undefined && before.misses >= 1;
        const firstOwnQuote = before.sample && quote === 'A';
        const base = firstOwnQuote ? emptyTerms() : before.quotes[quote];
        const next: State = {
          ...before,
          sample: before.sample && quote !== 'A',
          quotes: { ...before.quotes, [quote]: applyPatch(base, patches, { turnId, text: said.text }) },
          asked: answered && (!unclear || giveUp)
            ? [...before.asked, { quote: answered.quote, question: answered.question }]
            : before.asked,
          check: checks[0] ?? null,
          reprompt: unclear && !giveUp ? { kind: 'reprompt', quote, reason: 'off_topic' } : null,
          misses: unclear && !giveUp ? before.misses + 1 : 0,
        };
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
    // Answers given for the old trip may not settle the new one, so questions may be asked again.
    setState((s) => ({
      ...s, trip, asked: [], check: null, reprompt: null, misses: 0,
      quotes: { A: retrip(s.quotes.A, s.trip, trip), B: retrip(s.quotes.B, s.trip, trip) },
    }));
  }, []);

  const removeTerm = useCallback((quote: QuoteId, field: Field) => {
    setState((s) => ({
      ...s,
      check: null,
      reprompt: null,
      asked: s.asked.filter((a) => a.quote !== quote),
      quotes: { ...s.quotes, [quote]: applyPatch(s.quotes[quote], [{ field, clear: true, evidenceText: '' } as TermPatch], { turnId: '', text: '' }) },
    }));
  }, []);

  const reset = useCallback(() => {
    run.current++;
    hush();
    setState(fresh());
    setPhase('idle');
    setError(null);
    setHeard(null);
    setPicked(null);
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
    removeTerm,
    reset,
    speak,
    play,
    hush,
  };
}
