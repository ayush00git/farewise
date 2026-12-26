'use client';

import { useState } from 'react';
import type { Decision, Lang, QuoteId, Range } from '@/contract';
import { show } from '@/phrases';
import { FareScale } from './FareScale';
import { rupees, STRINGS } from './strings';
import { Terms } from './Terms';
import { TripLine } from './TripLine';
import { useFarewise } from './useFarewise';
import { useRecorder } from './useRecorder';

const QUOTES: QuoteId[] = ['A', 'B'];

/** Things a visitor can say next, so nobody faces a blank microphone. */
function samples(prompt: { kind: string; quote?: QuoteId; question?: string }): string[] {
  if (prompt.kind === 'need_price' && prompt.quote === 'A') return ['Saadhe aath hazaar, sab kuch included, koi extra nahi'];
  if (prompt.kind === 'need_price')
    return ['₹18 per km, toll driver sab kuch included, koi minimum nahi', '₹14/km, driver ka 500 alag se, toll extra', '₹9,000 total, parking alag'];
  if (prompt.kind === 'ask' && prompt.question === 'returnBilled') return ['Sirf jaane ka', 'Aana-jaana dono ka lagega'];
  if (prompt.kind === 'ask' && prompt.question === 'confirm_total') return ['Haan, pakka', 'Nahi, toll alag se lagega'];
  if (prompt.kind === 'check_value') return ['Haan', 'Nahi'];
  if (prompt.kind === 'ask' || prompt.kind === 'reprompt') return ['Included hai', 'Abhi nahi bata sakta'];
  return [];
}

function whyStopped(d: Extract<Decision, { kind: 'winner' }>, ranges: Record<QuoteId, Range>, lang: Lang): string {
  const s = STRINGS[lang];
  const loser: QuoteId = d.quote === 'A' ? 'B' : 'A';
  const fields = [...new Set(d.skipped.map((x) => s.fields[x.field]))].join(', ');
  const least = rupees(ranges[loser].low);
  const most = rupees(ranges[d.quote].high!);
  return lang === 'hi-IN'
    ? `${fields} के बारे में नहीं पूछा। ये सब मुफ़्त हों, तब भी Driver ${loser} कम से कम ${least} का है, और Driver ${d.quote} ज़्यादा से ज़्यादा ${most} का।`
    : `We did not ask about ${fields.toLowerCase().replace('gst', 'GST')}. Even if all of it is free, Driver ${loser} costs at least ${least}, and Driver ${d.quote} costs at most ${most}.`;
}

export function Farewise() {
  const f = useFarewise();
  const s = STRINGS[f.lang];
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const recorder = useRecorder(
    (clip) => void f.submit({ clip }, f.speaker),
    () => f.setError('mic'),
  );
  const busy = f.phase !== 'idle';
  const { prompt } = f;

  const line =
    prompt.kind === 'need_price' && prompt.quote === 'A' ? s.startA : show(prompt, f.lang);
  const offer = f.offer && show(f.offer, f.lang);

  const send = (text: string) => {
    if (!text.trim() || busy) return;
    setDraft('');
    setCopied(false);
    void f.submit({ text }, f.speaker);
  };

  return (
    <main className="mx-auto max-w-3xl px-5 pt-6 pb-24 sm:px-8 sm:pt-10">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-xl font-semibold">Farewise</h1>
        <div className="flex gap-4 text-base">
          {(['hi-IN', 'en-IN'] as const).map((l) => (
            <button
              key={l}
              lang={l}
              aria-pressed={f.lang === l}
              onClick={() => f.setLang(l)}
              className={`tap ${f.lang === l ? 'underline decoration-taxi decoration-3 underline-offset-6' : 'text-muted'}`}
            >
              {l === 'hi-IN' ? 'हिन्दी' : 'English'}
            </button>
          ))}
        </div>
      </header>

      <div className="mt-8 pointer-coarse:mt-3">
        <TripLine trip={f.trip} lang={f.lang} disabled={busy} onChange={f.setTrip} />
      </div>

      <section className="mt-8" aria-label={s.tagline}>
        <FareScale
          lang={f.lang}
          winner={prompt.kind === 'winner' ? prompt.quote : null}
          rows={QUOTES.map((id) => ({
            id,
            range: f.ranges[id],
            priced: f.quotes[id].pricing.status === 'known' || f.quotes[id].confirmedTotal.status === 'known',
          }))}
        />
      </section>

      <section className="mt-12">
        <p className="max-w-[26ch] text-3xl leading-tight font-semibold text-balance sm:text-4xl" aria-live="polite">
          {line}
        </p>
        {prompt.kind === 'winner' && prompt.skipped.length > 0 && (
          <p className="mt-4 max-w-prose text-lg text-muted">{whyStopped(prompt, f.ranges, f.lang)}</p>
        )}

        <p className="mt-4 min-h-7 text-lg text-muted" role="status">
          {f.phase === 'listening' ? s.listening : f.phase === 'thinking' ? s.thinking : f.heard && <q>{f.heard}</q>}
        </p>
        {f.error && (
          <p className="mt-1 text-lg text-alert" role="alert">
            {s.errors[f.error]}
            {f.retry && (
              <button className="tap ml-3 text-ink underline underline-offset-4" onClick={f.retry}>
                {s.tryAgain}
              </button>
            )}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-4">
          <button
            disabled={busy}
            onClick={() => {
              f.hush();
              f.setError(null);
              setCopied(false);
              if (recorder.recording) recorder.stop();
              else void recorder.start();
            }}
            className={`min-w-36 px-7 py-3.5 text-xl font-semibold disabled:opacity-40 ${recorder.recording ? 'bg-ink text-white' : 'bg-taxi text-ink'}`}
          >
            {recorder.recording ? s.stop : s.speak}
          </button>
          <fieldset className="flex items-baseline gap-3">
            <legend className="sr-only">{s.speakingAs}</legend>
            {QUOTES.map((id) => (
              <button
                key={id}
                aria-pressed={f.speaker === id}
                disabled={busy || recorder.recording}
                onClick={() => f.setPicked(id)}
                className={`tap text-lg ${f.speaker === id ? 'underline decoration-taxi decoration-3 underline-offset-6' : 'text-muted'}`}
              >
                {s.driver} {id}
              </button>
            ))}
          </fieldset>
        </div>

        <form
          className="mt-6 flex max-w-xl items-baseline gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <input
            aria-label={s.typeHere}
            placeholder={s.typeHere}
            maxLength={800}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1 border-b border-ink bg-transparent py-1.5 text-lg placeholder:text-muted focus:shadow-[0_2px_0_var(--color-ink)] focus:outline-none"
          />
          <button disabled={busy || !draft.trim()} className="tap py-1.5 text-lg underline underline-offset-4 disabled:text-muted disabled:no-underline">
            {s.send}
          </button>
        </form>

        {samples(prompt).length > 0 && (
          <div className="mt-5">
            <p className="text-muted">{s.samples}</p>
            <ul className="mt-1 space-y-1 pointer-coarse:mt-0 pointer-coarse:space-y-0">
              {samples(prompt).map((text) => (
                <li key={text}>
                  <button disabled={busy} onClick={() => send(text)} className="tap text-left text-lg underline decoration-line underline-offset-4 hover:decoration-ink">
                    {text}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-muted pointer-coarse:mt-3 pointer-coarse:gap-y-0">
          <button className="tap underline underline-offset-4" onClick={() => void f.speak(prompt)}>
            {s.replay}
          </button>
          <button className="tap underline underline-offset-4" aria-pressed={f.muted} onClick={f.toggleMute}>
            {f.muted ? s.unmute : s.mute}
          </button>
          <label className="tap cursor-pointer underline underline-offset-4 focus-within:outline-2">
            {s.upload}
            <input
              type="file"
              accept="audio/*,.opus,.m4a"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void f.submit({ clip: file }, f.speaker);
              }}
            />
          </label>
          <button className="tap underline underline-offset-4" onClick={f.reset}>
            {s.startOver}
          </button>
        </div>
      </section>

      {offer && (
        <section className="mt-12 border-l-4 border-taxi pl-5">
          <h2 className="text-muted">{s.offer}</h2>
          <p className="mt-1 max-w-prose text-xl">{offer}</p>
          <button
            className="tap mt-3 underline underline-offset-4 pointer-coarse:mt-1"
            onClick={() => void navigator.clipboard.writeText(offer).then(() => setCopied(true), () => {})}
          >
            {copied ? s.copied : s.copy}
          </button>
        </section>
      )}

      <section className="mt-16">
        <h2 className="text-2xl font-semibold">{s.whatTheySaid}</h2>
        <div className="mt-5 grid gap-x-10 gap-y-10 md:grid-cols-2">
          {QUOTES.map((id) => (
            <Terms
              key={id}
              id={id}
              terms={f.quotes[id]}
              disabled={busy}
              lang={f.lang}
              clips={f.clips}
              onPlay={f.play}
              onRemove={(fields) => f.remove(id, fields)}
            />
          ))}
        </div>
      </section>
    </main>
  );
}
