/** Turns the "write your own" wildcard on or off at setup. */
export function CustomToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <fieldset className="field">
      <legend>Extras</legend>
      <div className="choices">
        <label className="choice">
          <input type="checkbox" name="custom" checked={value} onChange={(e) => onChange(e.target.checked)} />
          <span>
            Write-your-own wildcard <small>Each of you asks one</small>
          </span>
        </label>
      </div>
    </fieldset>
  );
}
