import type { Lang, QuoteId, Range } from '@/contract';
import { rupees, STRINGS } from './strings';

interface Row {
  id: QuoteId;
  range: Range;
  priced: boolean;
}

/** Both fares on one rupee scale. An unclear fare is a long bar; a settled one is a single mark. */
export function FareScale({ rows, winner, lang }: { rows: Row[]; winner: QuoteId | null; lang: Lang }) {
  const s = STRINGS[lang];
  const known = rows.filter((r) => r.priced).flatMap((r) => [r.range.low, r.range.high ?? r.range.low * 1.35]);
  const max = Math.max(1000, ...known) * 1.08;
  const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`;

  return (
    <div className="space-y-6">
      {rows.map(({ id, range, priced }) => {
        const { low, high } = range;
        const exact = high !== null && high === low;
        const active = winner === id;
        return (
          <div key={id}>
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-lg">
                {s.driver} {id}
              </span>
              <span className={`text-right text-2xl sm:text-3xl ${priced ? 'font-semibold' : 'text-base! text-muted'}`}>
                {!priced
                  ? s.noPrice
                  : exact
                    ? rupees(low)
                    : high === null
                      ? `${rupees(low)} ${s.orMore}`
                      : `${rupees(low)} – ${rupees(high)}`}
              </span>
            </div>
            <div className="relative mt-2 h-4 border-b border-ink" aria-hidden>
              {priced && (
                <div
                  className={`absolute bottom-0 h-3 min-w-1.5 transition-all duration-700 ease-out ${active ? 'bg-taxi' : 'bg-ink'} ${
                    high === null ? 'opacity-35' : ''
                  }`}
                  style={{ left: pct(low), width: high === null ? `calc(100% - ${pct(low)})` : `calc(${pct(high)} - ${pct(low)})` }}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
