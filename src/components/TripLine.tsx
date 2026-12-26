import type { Lang, Trip } from '@/contract';
import { STRINGS } from './strings';

const field = 'border-b border-ink bg-transparent text-center outline-offset-4 pointer-coarse:pt-4 pointer-coarse:pb-0.5';

function Count({ value, min, max, width, label, onChange }: {
  value: number; min: number; max: number; width: string; label: string; onChange: (n: number) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      className={`${field} ${width}`}
      defaultValue={value}
      key={value}
      min={min}
      max={max}
      onBlur={(e) => {
        const n = Math.round(Number(e.target.value));
        if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        else e.target.value = String(value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

export function TripLine({ trip, lang, disabled, onChange }: { trip: Trip; lang: Lang; disabled: boolean; onChange: (t: Trip) => void }) {
  const s = STRINGS[lang];
  const set = (part: Partial<Trip>) => {
    const next = { ...trip, ...part };
    if (JSON.stringify(next) !== JSON.stringify(trip)) onChange(next);
  };
  return (
    <fieldset disabled={disabled} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-3 text-base sm:gap-x-2 sm:text-lg">
      <Count value={trip.distanceKm} min={1} max={5000} width="w-12" label={s.km} onChange={(distanceKm) => set({ distanceKm })} />
      <span>{s.km},</span>
      <select
        aria-label={s.oneWay}
        className={`${field} appearance-none px-1`}
        value={trip.type}
        onChange={(e) => set({ type: e.target.value as Trip['type'] })}
      >
        <option value="one_way">{s.oneWay}</option>
        <option value="round_trip">{s.roundTrip}</option>
      </select>
      <Count value={trip.days} min={1} max={30} width="w-7" label={s.days[1]!} onChange={(days) => set({ days, nights: Math.max(0, days - 1) })} />
      <span>{s.days[trip.days === 1 ? 0 : 1]},</span>
      <Count value={trip.nights} min={0} max={30} width="w-7" label={s.nights[1]!} onChange={(nights) => set({ nights })} />
      <span>{s.nights[trip.nights === 1 ? 0 : 1]}</span>
    </fieldset>
  );
}
