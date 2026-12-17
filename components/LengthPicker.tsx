import type { GameLength } from '@/content/questions';

/** Minutes for a full game (all three rounds plus the closing). */
const OPTIONS: { value: GameLength; label: string; minutes: number }[] = [
  { value: 'short', label: 'Short', minutes: 25 },
  { value: 'standard', label: 'Standard', minutes: 45 },
  { value: 'long', label: 'Long', minutes: 60 },
];

/** Rough time for the chosen number of rounds; the closing counts as about half a round. */
function estimate(fullMinutes: number, rounds: number): string {
  if (rounds >= 3) return fullMinutes >= 60 ? '1 hr+' : `~${fullMinutes} min`;
  const m = Math.round(((fullMinutes * (rounds + 0.5)) / 3.5) / 5) * 5;
  return `~${Math.max(5, m)} min`;
}

export function LengthPicker({ value, onChange, rounds = 3 }: { value: GameLength; onChange: (v: GameLength) => void; rounds?: number }) {
  return (
    <fieldset className="field">
      <legend>Game length</legend>
      <div className="choices">
        {OPTIONS.map((o) => (
          <label key={o.value} className="choice">
            <input type="radio" name="length" value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>
              {o.label} <small>{estimate(o.minutes, rounds)}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
