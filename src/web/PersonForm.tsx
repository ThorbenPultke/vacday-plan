import { useState } from 'preact/hooks';
import { regions, type Region } from '../shared/holidays.ts';
import {
  COLORS,
  DEFAULT_DAYS,
  DEFAULT_WEEKLY_HOURS,
  eveRules,
  rulesOf,
  withRules,
  type EveRule,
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
  const last = others.at(-1);
  const own = person && rulesOf(person, year);
  // Most people of a household live in the same state.
  const suggested = own ?? (last && rulesOf(last, year));
  const [region, setRegion] = useState<Region | ''>(suggested?.region ?? '');
  const [eves, setEves] = useState<EveRule>(suggested?.eves ?? 'half');
  const [workdays, setWorkdays] = useState(own?.workdays ?? [0, 1, 2, 3, 4]);
  const [amounts, setAmounts] = useState({
    days: own?.days ?? DEFAULT_DAYS,
    carryOver: own?.carryOver ?? 0,
    extra: own?.extra ?? 0,
    weeklyHours: own?.weeklyHours ?? DEFAULT_WEEKLY_HOURS,
  });
  const [color, setColor] = useState(() => {
    if (person) return person.color;
    const taken = new Set(others.map((other) => other.color));
    const free = Array.from({ length: COLORS }, (_, index) => index).find((c) => !taken.has(c));
    return free ?? others.length % COLORS;
  });

  const amountInput = (
    key: keyof typeof amounts,
    label: string,
    limits = { min: 0, max: 366, step: '0.5' },
  ) => (
    <label class="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        {...limits}
        required
        defaultValue={String(amounts[key])}
        onInput={(event) => setAmounts({ ...amounts, [key]: event.currentTarget.valueAsNumber })}
      />
    </label>
  );

  async function submit(event: Event) {
    event.preventDefault();
    if (!region) return;
    setBusy(true);
    const rules = { ...amounts, region, workdays, eves };
    await onSave({ name, color, years: withRules(person ?? { years: {} }, year, rules) });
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
        {amountInput('days', t.daysIn(year))}
        {amountInput('carryOver', t.carryOver(year - 1))}
        {amountInput('extra', t.extra(year))}
        {amountInput('weeklyHours', t.weeklyHours, { min: 1, max: 100, step: 'any' })}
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
      <fieldset>
        <legend>{t.eves}</legend>
        <div class="choices">
          {eveRules.map((value) => (
            <label key={value} class="check">
              <input
                type="radio"
                name="eves"
                checked={eves === value}
                onChange={() => setEves(value)}
              />
              <span>{t.eveRules[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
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
      {person && <small>{t.appliesFrom(year)}</small>}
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
