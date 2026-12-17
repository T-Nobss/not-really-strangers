import { ROUNDS } from '@/content/questions';

/** Choose which of the three rounds to play. At least one stays selected; the closing always follows. */
export function RoundsPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const toggle = (i: number) => {
    const next = value.includes(i) ? value.filter((r) => r !== i) : [...value, i].sort();
    if (next.length) onChange(next);
  };
  return (
    <fieldset className="field">
      <legend>Rounds</legend>
      <div className="choices">
        {ROUNDS.map((r, i) => {
          const on = value.includes(i);
          return (
            <label key={r.id} className="choice">
              <input
                type="checkbox"
                name="rounds"
                value={r.id}
                checked={on}
                disabled={on && value.length === 1}
                onChange={() => toggle(i)}
              />
              <span>
                {r.name} <small>{HINTS[r.id]}</small>
              </span>
            </label>
          );
        })}
      </div>
      <p className="small muted" style={{ marginTop: 6 }}>
        Pick one, two or all three. The closing questions always end the game.
      </p>
    </fieldset>
  );
}

const HINTS: Record<string, string> = {
  perception: 'Light · first impressions',
  connection: 'Warmer · about you two',
  reflection: 'Deep · vulnerable',
};

export function roundsLabel(rounds: number[]): string {
  return rounds.length === ROUNDS.length ? 'All rounds' : rounds.map((i) => ROUNDS[i].name).join(' + ');
}
