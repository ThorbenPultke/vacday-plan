import { useState } from 'preact/hooks';
import { regions, type Region } from '../shared/holidays.ts';
import {
  allowanceOf,
  COLORS,
  type Allowance,
  type Person,
  type PersonInput,
} from '../shared/vacation.ts';
import { t, weekdayNames } from './i18n.ts';
import { Pill, toggle } from './ui.tsx';

interface Props {
  year: number;
  person?: Person | undefined;
  /** Everyone else, to suggest the same state and a color that is not taken. */
  others: Person[];
  onSave: (input: PersonInput) => Promise<void>;
  onDelete?: () => void;
}

export function PersonForm({ year, person, others, onSave, onDelete }: Props) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(person?.name ?? '');
  const [region, setRegion] = useState<Region | ''>(person?.region ?? others.at(-1)?.region ?? '');
  const [workdays, setWorkdays] = useState(person?.workdays ?? [0, 1, 2, 3, 4]);
  const [evesFree, setEvesFree] = useState(person?.evesFree ?? others.at(-1)?.evesFree ?? false);
  const [color, setColor] = useState(() => {
    if (person) return person.color;
    const taken = new Set(others.map((other) => other.color));
    const free = Array.from({ length: COLORS }, (_, index) => index).find((c) => !taken.has(c));
    return free ?? others.length % COLORS;
  });
  const [allowance, setAllowance] = useState<Allowance>(() =>
    allowanceOf(person ?? { allowances: {} }, year),
  );

  const daysInput = (key: keyof Allowance, label: string) => (
    <label class="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min="0"
        max="366"
        step="0.5"
        required
        defaultValue={String(allowance[key])}
        onInput={(event) =>
          setAllowance({ ...allowance, [key]: event.currentTarget.valueAsNumber })
        }
      />
    </label>
  );

  async function submit(event: Event) {
    event.preventDefault();
    if (!region) return;
    setBusy(true);
    const allowances = { ...person?.allowances, [year]: allowance };
    await onSave({ name, color, region, workdays, evesFree, allowances });
    setBusy(false);
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label class="field">
        {t.name}
        <input
          value={name}
          onInput={(event) => setName(event.currentTarget.value)}
          required
          pattern=".*\S.*"
          maxLength={40}
          autocomplete="off"
          autofocus={!person}
        />
      </label>
      <div class="columns">
        {daysInput('days', t.daysIn(year))}
        {daysInput('carryOver', t.carryOver(year - 1))}
      </div>
      <label class="field">
        {t.region}
        <select
          value={region}
          required
          onChange={(event) => setRegion(event.currentTarget.value as Region)}
        >
          <option value="" disabled>
            {t.choose}
          </option>
          {regions.map((value) => (
            <option key={value} value={value}>
              {t.regions[value]}
            </option>
          ))}
        </select>
      </label>
      <label class="check">
        <input type="checkbox" checked={evesFree} onChange={() => setEvesFree(!evesFree)} />
        <span>
          {t.evesFree}
          <small>{t.evesHint}</small>
        </span>
      </label>
      <fieldset>
        <legend>{t.workdays}</legend>
        <div class="pills">
          {weekdayNames.map((label, day) => (
            <Pill
              key={day}
              checked={workdays.includes(day)}
              onChange={() => setWorkdays(toggle(workdays, day))}
            >
              {label}
            </Pill>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t.color}</legend>
        <div class="swatches">
          {Array.from({ length: COLORS }, (_, index) => (
            <input
              key={index}
              type="radio"
              name="color"
              data-color={index}
              aria-label={t.colorNumber(index + 1)}
              checked={color === index}
              onChange={() => setColor(index)}
            />
          ))}
        </div>
      </fieldset>
      <footer>
        {onDelete && (
          <button type="button" class="danger" onClick={onDelete}>
            {t.delete}
          </button>
        )}
        <button class="primary" disabled={busy || workdays.length === 0}>
          {t.save}
        </button>
      </footer>
    </form>
  );
}
