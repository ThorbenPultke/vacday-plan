import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { titleOf } from '../shared/calendar.ts';
import { addDays, dayOf, daysBetween, weekdayOf, yearOf, type Day } from '../shared/dates.ts';
import { holidaysOf } from '../shared/holidays.ts';
import { costInPeriod, costOf, rulesOf, type Period, type Person } from '../shared/vacation.ts';
import { cost, language, longDate, monthNames, range, t, weekdayNames } from './i18n.ts';

interface Props {
  year: number;
  today: Day;
  people: Person[];
  periods: Period[];
  onCreate: (start: Day, end: Day) => void;
  onOpen: (period: Period) => void;
}

interface Selection {
  from: Day;
  to: Day;
  /** Selected by dragging, as opposed to clicking the first and the last day. */
  drag: boolean;
}

const dayAt = (target: EventTarget | null) =>
  target instanceof Element
    ? (target.closest<HTMLElement>('[data-day]')?.dataset.day ?? null)
    : null;

const ordered = ({ from, to }: Selection): [Day, Day] => (from <= to ? [from, to] : [to, from]);

const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function YearCalendar({ year, today, people, periods, onCreate, onOpen }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [cursor, setCursor] = useState<Day>(today);
  // Only one day can be reached with the tab key; arrow keys lead to the others.
  const focusable = yearOf(cursor) === year ? cursor : dayOf(year, 1, 1);

  const months = useMemo(
    () =>
      monthNames.map((name, index) => {
        const first = dayOf(year, index + 1, 1);
        const days = daysBetween(first, addDays(dayOf(year, index + 2, 1), -1)).map((day) => {
          const holiday = people
            .map((person) => holidaysOf(year, rulesOf(person, year).region).get(day))
            .find(Boolean);
          const entries = periods.filter((period) => period.start <= day && day <= period.end);
          const lanes = people.map((person) => {
            const period = entries.find(({ people: ids }) => ids.includes(person.id));
            return period ? { person, cost: costInPeriod(day, period, person) } : null;
          });
          return { day, holiday, entries, lanes, weekend: weekdayOf(day) > 4 };
        });
        return { name, offset: weekdayOf(first), days };
      }),
    [year, people, periods],
  );

  useEffect(() => {
    if (!selection) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelection(null);
    };
    const release = () => {
      if (!selection.drag) return;
      setSelection(null);
      if (selection.from !== selection.to) onCreate(...ordered(selection));
    };
    window.addEventListener('keydown', cancel);
    window.addEventListener('pointerup', release);
    return () => {
      window.removeEventListener('keydown', cancel);
      window.removeEventListener('pointerup', release);
    };
  }, [selection, onCreate]);

  function click(day: Day) {
    if (selection && !selection.drag) {
      setSelection(null);
      onCreate(...ordered({ ...selection, to: day }));
      return;
    }
    const entries = periods.filter((period) => period.start <= day && day <= period.end);
    if (entries.length === 1 && entries[0]) onOpen(entries[0]);
    else setSelection({ from: day, to: day, drag: false });
  }

  function move(event: KeyboardEvent) {
    const step = steps[event.key];
    const day = dayAt(event.target);
    if (!step || !day) return;
    event.preventDefault();
    const next = addDays(day, step);
    if (yearOf(next) !== year) return;
    setCursor(next);
    if (selection) setSelection({ ...selection, to: next });
    grid.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus();
  }

  function hover(day: Day | null) {
    if (selection && day && day !== selection.to) setSelection({ ...selection, to: day });
  }

  const [start, end] = selection ? ordered(selection) : ['', ''];

  return (
    <>
      <div
        ref={grid}
        class={`year ${selection ? 'selecting' : ''}`}
        onKeyDown={move}
        onPointerDown={(event) => {
          // Touching and moving scrolls the page, so days are only dragged over with a mouse.
          const day = dayAt(event.target);
          if (event.pointerType !== 'mouse' || event.button !== 0 || !day || selection) return;
          setSelection({ from: day, to: day, drag: true });
        }}
        onPointerOver={(event) => {
          if (event.pointerType === 'mouse') hover(dayAt(event.target));
        }}
        onClick={(event) => {
          const day = dayAt(event.target);
          if (day) click(day);
        }}
      >
        {months.map(({ name, offset, days }) => (
          <section key={name} class="month" aria-label={`${name} ${year}`}>
            <h3>{name}</h3>
            <div class="days">
              {weekdayNames.map((label) => (
                <span key={label} class="weekday" aria-hidden="true">
                  {label.slice(0, 2)}
                </span>
              ))}
              {days.map(({ day, holiday, entries, lanes, weekend }, index) => {
                const names = [
                  longDate(day),
                  holiday && t.holidays[holiday],
                  ...entries.map((period) => titleOf(period, language)),
                ].filter(Boolean);
                const classes = [
                  'day',
                  weekend && 'weekend',
                  holiday && 'holiday',
                  day === today && 'today',
                  selection && start <= day && day <= end && 'selected',
                ];
                return (
                  <button
                    key={day}
                    type="button"
                    data-day={day}
                    class={classes.filter(Boolean).join(' ')}
                    style={index === 0 ? { gridColumnStart: String(offset + 1) } : undefined}
                    tabIndex={day === focusable ? 0 : -1}
                    title={holiday && t.holidays[holiday]}
                    aria-label={names.join(', ')}
                    aria-current={day === today ? 'date' : undefined}
                    onFocus={() => setCursor(day)}
                  >
                    <span class="date">{index + 1}</span>
                    {lanes.map((lane, position) => (
                      <i
                        key={position}
                        class="lane"
                        data-color={lane?.person.color}
                        data-cost={lane?.cost}
                      />
                    ))}
                  </button>
                );
              })}
            </div>
            <p class="holidays">
              {days.map(
                ({ day, holiday }, index) =>
                  holiday && (
                    <span key={day}>
                      <b>{index + 1}</b> {t.holidays[holiday]}
                    </span>
                  ),
              )}
            </p>
          </section>
        ))}
      </div>
      {selection && (selection.from !== selection.to || !selection.drag) && (
        <div class="bar" role="status">
          <div>
            {selection.from === selection.to ? t.pickLastDay : range(start, end)}
            {selection.from !== selection.to && (
              <small>
                {people.map((person) => (
                  <span key={person.id} class="dot" data-color={person.color}>
                    {person.name}:{' '}
                    {cost(costOf({ start, end, startHalf: false, endHalf: false }, person))}
                  </span>
                ))}
              </small>
            )}
          </div>
          {!selection.drag && (
            <button type="button" onClick={() => setSelection(null)}>
              {t.cancel}
            </button>
          )}
        </div>
      )}
    </>
  );
}
