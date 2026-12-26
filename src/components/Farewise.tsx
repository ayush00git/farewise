'use client';

import { useState } from 'react';
import type { QuoteId } from '@/contract';
import { Composer } from './Composer';
import { Fares } from './Fares';
import { Chevron, More } from './icons';
import { Sheet } from './Sheet';
import { describeTrip, STRINGS } from './strings';
import { Terms } from './Terms';
import { Thread } from './Thread';
import { TripSheet } from './TripSheet';
import { useFarewise } from './useFarewise';
import { useRecorder } from './useRecorder';

export function Farewise() {
  const f = useFarewise();
  const s = STRINGS[f.lang];
  const [sheet, setSheet] = useState<'trip' | 'menu' | QuoteId | null>(null);
  const recorder = useRecorder(f.micBlocked);
  const close = () => setSheet(null);
  const recording = recorder.state !== 'off';
  const locked = f.busy || recording;

  return (
    <main className="flex h-dvh flex-col">
      <header className="border-b border-line">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center pr-1.5 pl-4">
            <h1 className="flex-1 text-lg font-semibold">Farewise</h1>
            <button
              lang={f.lang === 'hi-IN' ? 'en-IN' : 'hi-IN'}
              className="h-11 px-2.5 text-muted"
              onClick={() => f.setLang(f.lang === 'hi-IN' ? 'en-IN' : 'hi-IN')}
            >
              {f.lang === 'hi-IN' ? 'English' : 'हिन्दी'}
            </button>
            <button aria-label={s.menu} className="grid size-11 place-items-center" onClick={() => setSheet('menu')}>
              <More />
            </button>
          </div>
          <button disabled={locked} className="-mt-2 flex h-11 items-center gap-1 px-4 text-muted" onClick={() => setSheet('trip')}>
            {describeTrip(f.trip, f.lang)}
            <Chevron className="size-4" />
          </button>
          {(f.priced.A || f.priced.B) && (
            <Fares lang={f.lang} ranges={f.ranges} priced={f.priced} winner={f.prompt.kind === 'winner' ? f.prompt.quote : null} onOpen={setSheet} />
          )}
        </div>
      </header>

      <Thread
        thread={f.thread}
        lang={f.lang}
        clips={f.clips}
        outbox={f.outbox}
        busy={f.busy}
        problem={f.error && s.errors[f.error]}
        retry={recording ? null : f.retry}
        offer={f.offer}
        onPlay={f.play}
        onHear={() => void f.speak(f.prompt)}
      />

      <Composer
        lang={f.lang}
        speaker={f.speaker}
        onSpeaker={f.pick}
        draft={f.draft}
        onDraft={f.type}
        suggestions={f.suggestions}
        busy={f.busy}
        recording={recorder.state}
        level={recorder.level}
        onSay={(text) => void f.submit({ text }, f.speaker)}
        onFile={(clip) => void f.submit({ clip }, f.speaker)}
        onRecord={() => {
          f.hush();
          const { speaker, submit } = f;
          void recorder.start((clip) => void submit({ clip }, speaker));
        }}
        onStop={recorder.stop}
        onCancel={recorder.cancel}
      />

      {sheet === 'trip' && <TripSheet trip={f.trip} lang={f.lang} onClose={close} onChange={f.setTrip} />}
      {sheet === 'menu' && (
        <Sheet title={s.menu} close={s.close} onClose={close}>
          <button className="mt-2 h-12 w-full border-b border-line text-left text-lg" onClick={() => { f.toggleMute(); close(); }}>
            {f.muted ? s.unmute : s.mute}
          </button>
          <button className="h-12 w-full text-left text-lg" onClick={() => { recorder.cancel(); f.reset(); close(); }}>
            {s.startOver}
          </button>
        </Sheet>
      )}
      {(sheet === 'A' || sheet === 'B') && (
        <Sheet title={`${s.driver} ${sheet}`} close={s.close} onClose={close}>
          <Terms
            terms={f.quotes[sheet]}
            disabled={locked}
            lang={f.lang}
            clips={f.clips}
            onPlay={f.play}
            onRemove={(fields) => { f.remove(sheet, fields); close(); }}
          />
        </Sheet>
      )}
    </main>
  );
}
