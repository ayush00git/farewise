import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Field, Lang, ListenResponse, QuoteId, Sayable, Trip, UnderstandRequest, UnderstandResponse } from '@/contract';
import { counterOffer, emptyTerms, priceRange } from '@/engine';
import { say } from '@/phrases';
import { ApiError, post } from './post';
import type { ErrorCode } from './strings';
import { editTrip, heardNothing, newTalk, openQuestion, promptFor, reliable, removeTerms, takeTurn } from './turn';

export type Phase = 'idle' | 'listening' | 'thinking';

const TRIP: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };

const fresh = () => newTalk(TRIP, { A: emptyTerms(), B: emptyTerms() });

/** One thing a visitor said, kept so it can be sent again. */
type Input = { text: string } | { clip: Blob | null };

export function useFarewise() {
  const [state, setState] = useState(fresh);
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState<{ code: ErrorCode; unsent?: { input: Input; quote: QuoteId } } | null>(null);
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
    async (input: Input, quote: QuoteId) => {
      const id = ++run.current;
      const current = () => run.current === id;
      hush();
      setProblem(null);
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
        const code = err instanceof ApiError ? err.code : 'unavailable';
        if (current()) setProblem({ code, unsent: code === 'unavailable' || code === 'busy' ? { input, quote } : undefined });
      } finally {
        if (current()) setPhase('idle');
      }
    },
    [hush, speak],
  );

  const setTrip = useCallback((trip: Trip) => {
    hush();
    setProblem(null);
    setState((s) => editTrip(s, trip));
  }, [hush]);

  const remove = useCallback((quote: QuoteId, fields: Field[]) => {
    hush();
    setProblem(null);
    setState((s) => removeTerms(s, quote, fields));
  }, [hush]);

  const reset = useCallback(() => {
    run.current++;
    hush();
    setState(fresh());
    setPhase('idle');
    setProblem(null);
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
    error: problem?.code ?? null,
    /** Sends the last words again. Gone once the trip or a term changes, because they may then answer another question. */
    retry: problem?.unsent ? () => void submit(problem.unsent!.input, problem.unsent!.quote) : null,
    lang,
    muted,
    heard,
    clips,
    ranges: { A: priceRange(state.trip, reliable(state, 'A')), B: priceRange(state.trip, reliable(state, 'B')) },
    offer: prompt.kind === 'winner' ? counterOffer(state.trip, reliable(state, 'A'), reliable(state, 'B')) : null,
    /** Nothing has been said yet for the driver who is up. */
    opening: prompt.kind === 'need_price',
    setLang,
    setPicked,
    setTrip,
    setError: (code: ErrorCode | null) => setProblem(code && { code }),
    toggleMute,
    submit,
    remove,
    reset,
    speak,
    play,
    hush,
  };
}
