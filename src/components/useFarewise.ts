import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startThread, updateThread } from '@/chat/thread';
import type { Field, Lang, ListenResponse, QuoteId, Sayable, Trip, UnderstandRequest, UnderstandResponse } from '@/contract';
import { counterOffer, emptyTerms, priceRange } from '@/engine';
import { say } from '@/phrases';
import { suggest } from '@/phrases/suggestions';
import { ApiError, post } from './post';
import type { ErrorCode } from './strings';
import { awaits, editTrip, heardNothing, newTalk, openQuestion, promptFor, reliable, removeTerms, takeTurn, verdict } from './turn';

const TRIP: Trip = { distanceKm: 350, type: 'one_way', days: 1, nights: 0 };

/** What is known, and the conversation that led there. Always changed together. */
function fresh() {
  const talk = newTalk(TRIP, { A: emptyTerms(), B: emptyTerms() });
  return { talk, thread: startThread(promptFor(talk)) };
}

/** One thing a visitor said, kept so it can be sent again. */
type Input = { text: string } | { clip: Blob | null };

/** What was just said and is not part of the conversation yet. `text` is null until a recording is written down. */
export interface Outbox {
  input: Input;
  quote: QuoteId;
  text: string | null;
}

export function useFarewise() {
  const [chat, setChat] = useState(fresh);
  const [busy, setBusy] = useState(false);
  const [outbox, setOutbox] = useState<Outbox | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [lang, switchLang] = useState<Lang>('hi-IN');
  const [muted, setMuted] = useState(false);
  const [picked, setPicked] = useState<QuoteId | null>(null);
  /** Words typed but not sent. They stay with the driver who was on screen when typing began. */
  const [draft, setDraft] = useState<{ text: string; quote: QuoteId } | null>(null);
  const [clips, setClips] = useState<Record<string, string>>({});

  const live = useRef({ chat, lang, muted });
  useEffect(() => {
    live.current = { chat, lang, muted };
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

  const { talk, thread } = chat;
  const prompt = useMemo(() => promptFor(talk), [talk]);
  /** The question behind a "sorry, say that again", so its suggestions stay useful. */
  const question = useMemo(() => openQuestion(talk) ?? verdict(talk), [talk]);
  const asked: QuoteId = 'quote' in question && question.kind !== 'winner' ? question.quote : 'B';
  const speaker = draft?.quote ?? picked ?? awaits(talk);

  const submit = useCallback(
    async (input: Input, quote: QuoteId) => {
      const id = ++run.current;
      const current = () => run.current === id;
      hush();
      setError(null);
      if ('clip' in input && !input.clip) {
        const { talk, thread } = live.current.chat;
        const next = heardNothing(talk, quote);
        // This may have overtaken a request that can no longer say it is done.
        setBusy(false);
        setOutbox(null);
        setChat({ talk: next, thread: updateThread(thread, promptFor(next)) });
        if (!live.current.muted) void speak(next.reprompt!);
        return;
      }
      setBusy(true);
      setOutbox({ input, quote, text: 'text' in input ? input.text.trim() : null });
      try {
        let said: Pick<ListenResponse, 'text' | 'words'> = { text: 'text' in input ? input.text.trim() : '', words: [] };
        const turnId = `t${id}`;
        if ('clip' in input) {
          const clip = input.clip!;
          const form = new FormData();
          form.append('audio', clip);
          said = (await (await post('/api/listen', form)).json()) as ListenResponse;
          if (!current()) return;
          setClips((c) => ({ ...c, [turnId]: URL.createObjectURL(clip) }));
          if (said.text) setOutbox({ input, quote, text: said.text });
        }
        const { talk, thread } = live.current.chat;
        if (!said.text) {
          const next = heardNothing(talk, quote);
          setChat({ talk: next, thread: updateThread(thread, promptFor(next)) });
          setOutbox(null);
          if (!live.current.muted) void speak(next.reprompt!);
          return;
        }

        const open = openQuestion(talk);
        const question = open?.quote === quote ? open : undefined;
        const req: UnderstandRequest = { quote, text: said.text, words: said.words, question, days: talk.trip.days };
        const answer = (await (await post('/api/understand', req)).json()) as UnderstandResponse;
        if (!current()) return;

        const next = takeTurn(talk, quote, { turnId, text: said.text }, answer, question);
        setChat({ talk: next, thread: updateThread(thread, promptFor(next), { kind: 'said', turnId, quote, text: said.text }) });
        setOutbox(null);
        setPicked(null);
        if (!live.current.muted) void speak(promptFor(next));
      } catch (err) {
        if (current()) setError(err instanceof ApiError ? err.code : 'unavailable');
      } finally {
        if (current()) setBusy(false);
      }
    },
    [hush, speak],
  );

  /** An unsent line may answer a question that is about to change, so it goes with it. */
  const drop = useCallback(() => {
    run.current++;
    hush();
    setBusy(false);
    setOutbox(null);
    setError(null);
    setPicked(null);
  }, [hush]);

  const setTrip = useCallback((trip: Trip) => {
    drop();
    setChat(({ talk, thread }) => {
      const next = editTrip(talk, trip);
      return { talk: next, thread: updateThread(thread, promptFor(next), { kind: 'trip', trip }) };
    });
  }, [drop]);

  const remove = useCallback((quote: QuoteId, fields: Field[]) => {
    drop();
    setChat(({ talk, thread }) => {
      const next = removeTerms(talk, quote, fields);
      return { talk: next, thread: updateThread(thread, promptFor(next), { kind: 'remove', quote, fields }) };
    });
  }, [drop]);

  const reset = useCallback(() => {
    drop();
    setDraft(null);
    setChat(fresh());
    setClips((c) => {
      Object.values(c).forEach(URL.revokeObjectURL);
      return {};
    });
  }, [drop]);

  const micBlocked = useCallback(() => {
    setOutbox(null);
    setError('mic');
  }, []);

  const setLang = useCallback((next: Lang) => {
    hush();
    switchLang(next);
  }, [hush]);

  const toggleMute = useCallback(() => {
    hush();
    setMuted((m) => !m);
  }, [hush]);

  const terms = { A: reliable(talk, 'A'), B: reliable(talk, 'B') };
  const { quotes, trip } = talk;
  const priced = (id: QuoteId) => quotes[id].pricing.status === 'known' || quotes[id].confirmedTotal.status === 'known';

  return {
    trip,
    quotes,
    thread,
    prompt,
    outbox,
    busy,
    error,
    /** Sends the last words again. */
    retry: outbox && (error === 'unavailable' || error === 'busy') ? () => void submit(outbox.input, outbox.quote) : null,
    speaker,
    /** Only for the driver being asked: "Yes" means nothing for the other one. */
    suggestions: speaker === asked ? suggest(question, lang) : [],
    lang,
    muted,
    clips,
    ranges: { A: priceRange(trip, terms.A), B: priceRange(trip, terms.B) },
    priced: { A: priced('A'), B: priced('B') },
    offer: prompt.kind === 'winner' ? counterOffer(trip, terms.A, terms.B) : null,
    setLang,
    draft: draft?.text ?? '',
    type: (text: string) => setDraft(text ? { text, quote: speaker } : null),
    pick: (quote: QuoteId) => {
      setPicked(quote);
      setDraft((d) => d && { ...d, quote });
    },
    setTrip,
    /** A blocked microphone. Nothing was said, so there is nothing to send again. */
    micBlocked,
    toggleMute,
    submit,
    remove,
    reset,
    speak,
    play,
    hush,
  };
}
