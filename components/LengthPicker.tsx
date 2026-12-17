import type { GameLength } from '@/content/questions';

const OPTIONS: { value: GameLength; label: string; hint: string }[] = [
  { value: 'short', label: 'Short', hint: '~25 min' },
  { value: 'standard', label: 'Standard', hint: '~45 min' },
  { value: 'long', label: 'Long', hint: '1 hr+' },
];

export function LengthPicker({ value, onChange }: { value: GameLength; onChange: (v: GameLength) => void }) {
  return (
    <fieldset className="field">
      <legend>Game length</legend>
      <div className="choices">
        {OPTIONS.map((o) => (
          <label key={o.value} className="choice">
            <input type="radio" name="length" value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>
              {o.label} <small>{o.hint}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
