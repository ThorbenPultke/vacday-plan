import { useState } from 'preact/hooks';
import { titleOf } from '../shared/calendar.ts';
import { addDays, isDay, lengthOf, yearOf } from '../shared/dates.ts';
import {
  balanceOf,
  costOf,
  findConflict,
  hoursOf,
  MAX_LENGTH,
  type Period,
  type PeriodInput,
  type Person,
  type State,
} from '../shared/vacation.ts';
import { cost, language, number, t } from './i18n.ts';
import { Pill, toggle } from './ui.tsx';

interface Props {
  initial: PeriodInput;
  /** ID of the period to change, if it is not a new one. */
  id?: string | undefined;
  state: State;
  onSave: (input: PeriodInput) => Promise<void>;
  onDelete?: () => void;
}

export function PeriodForm({ initial, id, state, onSave, onDelete }: Props) {
  const [input, setInput] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<PeriodInput>) => setInput({ ...input, ...change });

  const singleDay = input.start === input.end;
  const valid =
    isDay(input.start) &&
    isDay(input.end) &&
    input.end >= input.start &&
    lengthOf(input.start, input.end) <= MAX_LENGTH;
  const conflict = valid ? findConflict(input, state.periods, id) : null;
  const nameOf = (person: number) => state.people.find((other) => other.id === person)?.name;

  function setStart(start: string) {
    // Moves the end along, so that only one date has to be changed.
    const length = valid ? lengthOf(input.start, input.end) : 1;
    set({
      start,
      ...(isDay(start) && input.end < start ? { end: addDays(start, length - 1) } : {}),
    });
  }

  function summaryOf(person: Person) {
    if (!valid) return null;
    const days = costOf(input, person);
    if (!input.people.includes(person.id)) return <small>{cost(days)}</small>;
    if (input.overtime.includes(person.id)) {
      return (
        <>
          <strong>{t.hours(number(hoursOf(input, person)))}</strong>
          <small>{cost(days)}</small>
        </>
      );
    }
    const draft: Period = { ...input, id: 'draft', updatedAt: 0 };
    const periods = [...state.periods.filter((period) => period.id !== id), draft];
    const years = [...new Set([yearOf(input.start), yearOf(input.end)])];
    return (
      <>
        <strong>{cost(days)}</strong>
        {years.map((year) => {
          const { left } = balanceOf(person, periods, year);
          return (
            <small key={year} class={left < 0 ? 'over' : ''}>
              {t.leftIn(number(left), year)}
            </small>
          );
        })}
      </>
    );
  }

  const togglePerson = (id: number) =>
    set({
      people: toggle(input.people, id),
      overtime: input.overtime.filter((other) => other !== id),
    });

  async function submit(event: Event) {
    event.preventDefault();
    setBusy(true);
    // The box of the last day is hidden for a single day.
    await onSave(singleDay ? { ...input, endHalf: false } : input);
    setBusy(false);
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label class="field">
        {t.title}
        <input
          value={input.title}
          placeholder={t.titleExample}
          maxLength={80}
          autocomplete="off"
          autofocus={id === undefined}
          onInput={(event) => set({ title: event.currentTarget.value })}
        />
      </label>
      <div class="columns">
        <div>
          <label class="field">
            {t.firstDay}
            <input
              type="date"
              required
              min="2000-01-01"
              max="2100-12-31"
              value={input.start}
              onInput={(event) => setStart(event.currentTarget.value)}
            />
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={input.startHalf || (singleDay && input.endHalf)}
              onChange={(event) =>
                set({
                  startHalf: event.currentTarget.checked,
                  ...(singleDay ? { endHalf: false } : {}),
                })
              }
            />
            <span>{singleDay ? t.halfDay : t.fromNoon}</span>
          </label>
        </div>
        <div>
          <label class="field">
            {t.lastDay}
            <input
              type="date"
              required
              min={input.start}
              max={isDay(input.start) ? addDays(input.start, MAX_LENGTH - 1) : undefined}
              value={input.end}
              onInput={(event) => set({ end: event.currentTarget.value })}
            />
          </label>
          {!singleDay && (
            <label class="check">
              <input
                type="checkbox"
                checked={input.endHalf}
                onChange={(event) => set({ endHalf: event.currentTarget.checked })}
              />
              <span>{t.untilNoon}</span>
            </label>
          )}
        </div>
      </div>
      <fieldset>
        <legend>{t.who}</legend>
        <div class="costs">
          {state.people.map((person) => (
            <div key={person.id} role="group" aria-label={person.name}>
              <Pill
                color={person.color}
                checked={input.people.includes(person.id)}
                onChange={() => togglePerson(person.id)}
              >
                {person.name}
              </Pill>
              {input.people.includes(person.id) && (
                <Pill
                  small
                  color={person.color}
                  checked={input.overtime.includes(person.id)}
                  onChange={() => set({ overtime: toggle(input.overtime, person.id) })}
                >
                  {t.overtime}
                </Pill>
              )}
              <span class="cost">{summaryOf(person)}</span>
            </div>
          ))}
        </div>
      </fieldset>
      <label class="field">
        {t.comment}
        <textarea
          rows={2}
          maxLength={2000}
          placeholder={t.commentHint}
          value={input.comment}
          onInput={(event) => set({ comment: event.currentTarget.value })}
        />
      </label>
      {conflict && (
        <p class="error" role="alert">
          {t.conflict(conflict.people.map(nameOf).join(', '), titleOf(conflict.period, language))}
        </p>
      )}
      <footer>
        {onDelete && (
          <button type="button" class="danger" onClick={onDelete}>
            {t.delete}
          </button>
        )}
        <button
          class="primary"
          disabled={busy || !valid || conflict !== null || input.people.length === 0}
        >
          {t.save}
        </button>
      </footer>
    </form>
  );
}
