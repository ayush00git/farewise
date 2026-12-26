import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ChatMessage, Thread as Messages } from '@/chat/thread';
import type { CounterOffer, Lang } from '@/contract';
import { reason, show } from '@/phrases';
import { Play, Speaker } from './icons';
import { describeTrip, STRINGS } from './strings';
import type { Outbox } from './useFarewise';

interface Props {
  thread: Messages;
  lang: Lang;
  clips: Record<string, string>;
  /** What was just said and is still on its way. */
  outbox: Outbox | null;
  busy: boolean;
  problem: string | null;
  retry: (() => void) | null;
  offer: CounterOffer | null;
  onPlay: (src: string) => void;
  onHear: () => void;
}

export function Thread({ thread, lang, clips, outbox, busy, problem, retry, offer, onPlay, onHear }: Props) {
  const s = STRINGS[lang];
  const scroller = useRef<HTMLDivElement>(null);
  const reply = useRef<HTMLDivElement>(null);
  const latest = thread.findLast((m) => m.kind === 'app');
  useEffect(() => {
    const box = scroller.current!;
    // Down to the newest line, but never past the start of the latest reply.
    const start = reply.current ? reply.current.offsetTop - box.offsetTop - 16 : 0;
    const end = box.scrollHeight - box.clientHeight;
    box.scrollTo({ top: outbox ? end : Math.min(start, end), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [thread, outbox, problem]);

  const line = (m: ChatMessage) => {
    switch (m.kind) {
      case 'said':
        return <Said key={m.id} label={`${s.driver} ${m.quote}`} text={m.text} play={clips[m.turnId]} playLabel={s.heard} onPlay={onPlay} />;
      case 'trip':
        return <Note key={m.id}>{describeTrip(m.trip, lang)}</Note>;
      case 'remove':
        return <Note key={m.id}>{`${s.removed}: ${s.driver} ${m.quote}, ${m.fields.map((f) => s.fields[f]).join(', ')}`}</Note>;
      case 'app': {
        const now = m === latest && !outbox;
        const why = now && reason(m.prompt, lang);
        return (
          <div key={m.id} ref={m === latest ? reply : undefined}>
            {(m.prompt.kind === 'ask' || m.prompt.kind === 'check_value') && <span className="mb-1 block text-sm text-muted">{s.ask(m.prompt.quote)}</span>}
            <p className={now && m.prompt.kind === 'winner' ? 'max-w-[22ch] text-3xl leading-tight font-semibold text-balance' : 'max-w-[34ch] text-xl leading-snug'}>
              {show(m.prompt, lang)}
            </p>
            {thread.length === 1 && !outbox && <p className="mt-2 text-muted">{s.intro}</p>}
            {why && <p className="mt-2 max-w-prose text-muted">{why}</p>}
            {now && thread.length > 1 && (
              <button aria-label={s.hear} className="-ml-2.5 grid size-11 place-items-center text-muted hover:text-ink" onClick={onHear}>
                <Speaker className="size-5" />
              </button>
            )}
          </div>
        );
      }
    }
  };

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div role="log" aria-live="polite" className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-6 pb-4">
        {thread.map(line)}
        {!outbox && offer && <Offer offer={offer} lang={lang} />}
        {outbox && <Said label={`${s.driver} ${outbox.quote}`} text={outbox.text ?? <Dots label={s.recording} />} />}
        {busy && outbox?.text != null && <Dots label={s.thinking} />}
        {problem && (
          <p role="alert" className="text-alert">
            {problem}
            {retry && (
              <button className="tap ml-3 text-ink underline underline-offset-4" onClick={retry}>
                {s.tryAgain}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

function Said({ label, text, play, playLabel, onPlay }: { label: string; text: ReactNode; play?: string; playLabel?: string; onPlay?: (src: string) => void }) {
  return (
    <div className="flex max-w-[85%] flex-col items-end self-end">
      <span className="mb-1 px-1 text-sm text-muted">{label}</span>
      <div className="flex items-center rounded-3xl bg-wash">
        {play && onPlay && (
          <button aria-label={playLabel} className="-mr-3 grid size-11 shrink-0 place-items-center" onClick={() => onPlay(play)}>
            <Play className="size-5" />
          </button>
        )}
        <div className="px-4 py-2.5 text-lg leading-snug wrap-anywhere">{text}</div>
      </div>
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-center text-sm text-muted">{children}</p>;

function Dots({ label }: { label: string }) {
  return (
    <span role="status" aria-label={label} className="flex h-6 items-center gap-1.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-1.5 animate-pulse rounded-full bg-muted" style={{ animationDelay: `${i * 200}ms` }} />
      ))}
    </span>
  );
}

function Offer({ offer, lang }: { offer: CounterOffer; lang: Lang }) {
  const s = STRINGS[lang];
  const text = show(offer, lang);
  /** The text that was copied, because the offer can change language after that. */
  const [copied, setCopied] = useState('');
  return (
    <section className="rounded-2xl border border-line p-4">
      <h2 className="text-sm text-muted">{s.offer(offer.quote)}</h2>
      <p className="mt-1 text-lg leading-snug">{text}</p>
      <button
        className="mt-3 h-11 rounded-full border border-ink px-5 font-semibold"
        onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(text), () => {})}
      >
        {copied === text ? s.copied : s.copy}
      </button>
    </section>
  );
}

