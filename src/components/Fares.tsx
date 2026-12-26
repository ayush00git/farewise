import type { Lang, QuoteId, Range } from '@/contract';
import { rupees, STRINGS } from './strings';

/** What each trip costs so far. Tapping a driver opens everything they said. */
export function Fares({ lang, ranges, priced, winner, onOpen }: {
  lang: Lang;
  ranges: Record<QuoteId, Range>;
  priced: Record<QuoteId, boolean>;
  winner: QuoteId | null;
  onOpen: (id: QuoteId) => void;
}) {
  const s = STRINGS[lang];
  return (
    <div className="grid grid-cols-2 divide-x divide-line border-t border-line">
      {(['A', 'B'] as const).map((id) => {
        const { low, high } = ranges[id];
        return (
          <button key={id} className="px-4 py-2 text-left" onClick={() => onOpen(id)}>
            <span className="block text-sm text-muted">
              {s.driver} {id}
            </span>
            {priced[id] ? (
              <span className={`font-semibold ${winner === id ? 'underline decoration-taxi decoration-3 underline-offset-4' : ''}`}>
                {rupees(low)}
                {high === null ? <span className="font-normal text-muted"> {s.orMore}</span> : high !== low && ` – ${rupees(high)}`}
              </span>
            ) : (
              <span className="text-muted">{s.waiting}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
