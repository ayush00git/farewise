import { useState } from 'react';
import type { Lang, Trip } from '@/contract';
import { Sheet } from './Sheet';
import { STRINGS } from './strings';

const box = 'h-11 rounded-xl border border-line px-3 text-lg focus:border-ink focus:outline-none';

/** The trip is changed in one go, so the chat answers it once. */
export function TripSheet({ trip, lang, onChange, onClose }: { trip: Trip; lang: Lang; onChange: (t: Trip) => void; onClose: () => void }) {
  const s = STRINGS[lang];
  const [draft, setDraft] = useState({ distanceKm: String(trip.distanceKm), days: String(trip.days), nights: String(trip.nights), type: trip.type });
  const whole = (text: string, min: number, max: number) => {
    const n = Math.round(Number(text));
    return text.trim() && n >= min && n <= max ? n : null;
  };
  const distanceKm = whole(draft.distanceKm, 1, 5000);
  const days = whole(draft.days, 1, 30);
  const nights = whole(draft.nights, 0, 30);
  const valid = distanceKm !== null && days !== null && nights !== null;

  const number = (key: 'distanceKm' | 'days' | 'nights', label: string, unit: string) => (
    <label className="flex items-center justify-between gap-4">
      {label}
      <span className="flex items-center gap-2 text-muted">
        <input
          inputMode="numeric"
          className={`${box} w-24 text-right text-ink`}
          value={draft[key]}
          onChange={(e) => {
            const text = e.target.value.replace(/\D/g, '').slice(0, 4);
            // Nights follow the days until they are set by hand.
            setDraft((d) => ({ ...d, [key]: text, ...(key === 'days' && { nights: String(Math.max(0, Number(text) - 1)) }) }));
          }}
        />
        <span className="w-8">{unit}</span>
      </span>
    </label>
  );

  return (
    <Sheet title={s.trip} close={s.close} onClose={onClose}>
      <form
        method="dialog"
        className="mt-3 space-y-4 text-lg"
        onSubmit={() => {
          // A price for the whole trip is forgotten when the trip changes, so "Done" with nothing changed must do nothing.
          const same = distanceKm === trip.distanceKm && days === trip.days && nights === trip.nights && draft.type === trip.type;
          if (valid && !same) onChange({ distanceKm, days, nights, type: draft.type });
        }}
      >
        <fieldset className="grid grid-cols-2 gap-1 rounded-xl bg-wash p-1">
          <legend className="sr-only">{s.trip}</legend>
          {(['one_way', 'round_trip'] as const).map((type) => (
            <label key={type} className="grid h-11 cursor-pointer place-items-center rounded-lg has-checked:bg-white has-checked:font-semibold has-focus-visible:outline-2">
              <input type="radio" name="type" className="sr-only" checked={draft.type === type} onChange={() => setDraft((d) => ({ ...d, type }))} />
              {type === 'one_way' ? s.oneWay : s.roundTrip}
            </label>
          ))}
        </fieldset>
        {number('distanceKm', s.distance, 'km')}
        {number('days', s.days[1]!, '')}
        {number('nights', s.nights[1]!, '')}
        <button disabled={!valid} className="h-12 w-full rounded-full bg-ink font-semibold text-white disabled:opacity-40">
          {s.done}
        </button>
      </form>
    </Sheet>
  );
}
