import { YEARS } from '../../lib/urlState';

interface YearSelectProps {
  label: string;
  value: number;
  onChange: (year: number) => void;
  id?: string;
}

export function YearSelect({ label, value, onChange, id }: YearSelectProps) {
  return (
    <label className="field-control" htmlFor={id}>
      <span className="control-label">{label}</span>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {YEARS.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </label>
  );
}

interface YearStepperProps {
  label?: string;
  value: number;
  onChange: (year: number) => void;
}

export function YearStepper({ label = 'Year', value, onChange }: YearStepperProps) {
  const index = YEARS.indexOf(value as (typeof YEARS)[number]);
  const previous = index > 0 ? YEARS[index - 1] : null;
  const next = index >= 0 && index < YEARS.length - 1 ? YEARS[index + 1] : null;
  return (
    <div className="control-group">
      <label className="control-label" htmlFor="explore-year-select">
        {label}
      </label>
      <div className="year-stepper">
        <button
          type="button"
          aria-label="Previous year"
          disabled={previous === null}
          onClick={() => previous !== null && onChange(previous)}
        >
          ‹
        </button>
        <select
          id="explore-year-select"
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          {YEARS.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Next year"
          disabled={next === null}
          onClick={() => next !== null && onChange(next)}
        >
          ›
        </button>
      </div>
    </div>
  );
}
