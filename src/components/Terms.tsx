import type { Field, Lang, QuoteId, QuoteTerms } from '@/contract';
import { describe, FIELDS, STRINGS } from './strings';

interface Props {
  id: QuoteId;
  terms: QuoteTerms;
  sample: boolean;
  disabled: boolean;
  lang: Lang;
  clips: Record<string, string>;
  onPlay: (src: string, from?: number, to?: number) => void;
  onRemove: (fields: Field[]) => void;
}

/** Every term beside the driver's own words, so nothing has to be taken on trust. */
export function Terms({ id, terms, sample, disabled, lang, clips, onPlay, onRemove }: Props) {
  const s = STRINGS[lang];
  const flat = terms.pricing.status === 'known' && terms.pricing.value.kind === 'flat';
  const shown = FIELDS.filter((f) => {
    if (f === 'confirmedTotal') return terms[f].status !== 'unknown';
    return !(flat && (f === 'returnBilled' || f === 'minKm') && terms[f].status === 'unknown');
  });
  const rows: { fields: Field[]; key: string }[] = [];
  for (const f of shown) {
    const term = terms[f];
    const key = JSON.stringify([describe(f, terms, lang), term.status === 'unknown' ? null : term.evidence]);
    const isCharge = f !== 'pricing' && f !== 'returnBilled' && f !== 'minKm' && f !== 'confirmedTotal';
    const same = isCharge && rows.find((r) => r.key === key);
    if (same) same.fields.push(f);
    else rows.push({ fields: [f], key: isCharge ? key : f });
  }
  return (
    <section aria-label={`${s.driver} ${id}`}>
      <h3 className="border-b border-ink pb-2 text-lg font-semibold">
        {s.driver} {id}
        {sample && <span className="ml-2 text-base font-normal text-muted">{s.sampleQuote}</span>}
      </h3>
      <dl>
        {rows.map(({ fields }) => {
          const f = fields[0]!;
          const term = terms[f];
          const value = describe(f, terms, lang);
          const evidence = term.status === 'unknown' ? null : term.evidence;
          const clip = evidence && clips[evidence.turnId];
          return (
            <div key={f} className="grid grid-cols-[8.5rem_1fr] gap-x-3 border-b border-line py-2">
              <dt className="text-muted">{fields.map((x) => s.fields[x]).join(', ')}</dt>
              <dd className={value ? '' : 'text-muted'}>
                {value ?? s.notSaid}
                {evidence?.text && (
                  <span className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-sm text-muted">
                    <q>{evidence.text}</q>
                    {clip && (
                      <button className="underline underline-offset-2" onClick={() => onPlay(clip, evidence.start, evidence.end)}>
                        {s.heard}
                      </button>
                    )}
                    {!sample && (
                      <button disabled={disabled} className="underline underline-offset-2" onClick={() => onRemove(fields)}>
                        {f === 'pricing' ? s.clearQuote : s.remove}
                      </button>
                    )}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
