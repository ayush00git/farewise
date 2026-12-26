import { useEffect, useRef, type RefObject } from 'react';
import type { Lang, QuoteId } from '@/contract';
import { Chevron, Close, Mic, Plus, Send, Stop } from './icons';
import { STRINGS } from './strings';

interface Props {
  lang: Lang;
  /** Whose words come next. Always on show, so nobody answers for the wrong driver. */
  speaker: QuoteId;
  onSpeaker: (id: QuoteId) => void;
  draft: string;
  onDraft: (text: string) => void;
  suggestions: string[];
  busy: boolean;
  /** 'starting' while the browser asks for the microphone. */
  recording: 'off' | 'starting' | 'on';
  level: RefObject<number>;
  onSay: (text: string) => void;
  onFile: (file: File) => void;
  onRecord: () => void;
  onStop: () => void;
  onCancel: () => void;
}

const round = 'grid size-11 shrink-0 place-items-center rounded-full';

/** One bar for everything a visitor can do: talk, type, add a voice note, or tap a suggestion. */
export function Composer({ lang, speaker, onSpeaker, draft, onDraft, suggestions, busy, recording: state, level, onSay, onFile, onRecord, onStop, onCancel }: Props) {
  const s = STRINGS[lang];
  const recording = state !== 'off';
  const typed = draft.trim() !== '';

  const send = (text: string) => {
    if (busy || !text.trim()) return;
    onDraft('');
    onSay(text);
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {!recording && !busy && !typed && suggestions.length > 0 && (
        <ul aria-label={s.samples} className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-3 [scrollbar-width:none]">
          {suggestions.map((text) => (
            <li key={text} className="shrink-0">
              <button className="h-11 rounded-full border border-line px-4 whitespace-nowrap hover:border-ink" onClick={() => send(text)}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="rounded-3xl border border-line p-1.5 focus-within:border-ink"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        {recording ? (
          <Level key={state} level={level} label={s.recording} running={state === 'on'} />
        ) : (
          <input
            aria-label={s.typeHere}
            placeholder={s.typeHere}
            maxLength={800}
            value={draft}
            readOnly={busy}
            enterKeyHint="send"
            autoComplete="off"
            onChange={(e) => onDraft(e.target.value)}
            className="h-11 w-full bg-transparent px-3 text-lg placeholder:text-muted focus:outline-none"
          />
        )}
        <div className="flex items-center">
          {recording ? (
            <button type="button" aria-label={s.cancel} className={round} onClick={onCancel}>
              <Close />
            </button>
          ) : (
            <label className={`${round} cursor-pointer text-muted focus-within:outline-2 ${busy ? 'opacity-40' : ''}`}>
              <Plus />
              <span className="sr-only">{s.upload}</span>
              <input
                type="file"
                accept="audio/*,.opus,.m4a"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onFile(file);
                }}
              />
            </label>
          )}
          <label className="relative flex items-center">
            <select
              aria-label={s.quoteFor}
              value={speaker}
              disabled={busy || recording}
              onChange={(e) => onSpeaker(e.target.value as QuoteId)}
              className="h-11 appearance-none rounded-full bg-transparent pr-7 pl-2 font-semibold"
            >
              <option value="A">{s.driver} A</option>
              <option value="B">{s.driver} B</option>
            </select>
            {!recording && <Chevron className="pointer-events-none absolute right-1.5 size-4 text-muted" />}
          </label>
          <span className="flex-1" />
          {recording ? (
            <button type="button" aria-label={s.stop} className={`${round} bg-ink text-white`} onClick={onStop}>
              <Stop />
            </button>
          ) : typed ? (
            <button aria-label={s.send} disabled={busy} className={`${round} bg-ink text-white disabled:opacity-40`}>
              <Send />
            </button>
          ) : (
            <button type="button" aria-label={s.speak} disabled={busy} className={`${round} bg-taxi disabled:opacity-40`} onClick={onRecord}>
              <Mic />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

const BARS = 28;

/** Shows that the microphone hears something, and for how long. Drawn straight to the page, not through React. */
function Level({ level, label, running }: { level: RefObject<number>; label: string; running: boolean }) {
  const bars = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const heard = Array<number>(BARS).fill(0);
    const timer = setInterval(() => {
      heard.shift();
      heard.push(level.current);
      heard.forEach((v, i) => {
        (bars.current!.children[i] as HTMLElement).style.height = `${Math.max(12, v * 100)}%`;
      });
      clock.current!.textContent = `0:${String(Math.floor((Date.now() - started) / 1000)).padStart(2, '0')}`;
    }, 80);
    return () => clearInterval(timer);
  }, [level, running]);
  return (
    <div role="status" aria-label={label} className="flex h-11 items-center gap-4 px-3">
      <div ref={bars} className="flex h-6 flex-1 items-center justify-between">
        {Array.from({ length: BARS }, (_, i) => (
          <span key={i} className="w-0.5 rounded-full bg-ink" style={{ height: '12%' }} />
        ))}
      </div>
      <span ref={clock} className="text-muted">0:00</span>
    </div>
  );
}
