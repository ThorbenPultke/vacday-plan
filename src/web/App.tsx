import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { titleOf } from '../shared/calendar.ts';
import { dayOf, yearOf, type Day } from '../shared/dates.ts';
import {
  balanceOf,
  costOf,
  hoursOf,
  type Period,
  type PeriodInput,
  type Person,
  type PersonInput,
} from '../shared/vacation.ts';
import { api, ApiError, storedState } from './api.ts';
import { BackupPanel } from './BackupPanel.tsx';
import { ExportForm } from './ExportForm.tsx';
import { cost, language, number, range, t, time } from './i18n.ts';
import { useInstall } from './install.tsx';
import { PeriodForm } from './PeriodForm.tsx';
import { PersonForm } from './PersonForm.tsx';
import { Dialog, Icon } from './ui.tsx';
import { YearCalendar } from './YearCalendar.tsx';

type Open =
  | { kind: 'person'; person?: Person }
  | { kind: 'deletePerson'; person: Person }
  | { kind: 'period'; initial: PeriodInput; id?: string }
  | { kind: 'export'; periods: Period[] }
  | { kind: 'backup' }
  | { kind: 'install' };

interface Toast {
  text: string;
  undo?: () => void;
}

const FOCUS_KEY = 'vacday.person';

/** As a popover, a message is also visible above a dialog. */
function showOnTop(element: HTMLElement | null) {
  element?.showPopover();
}

function localToday(): Day {
  const now = new Date();
  return dayOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Scrolls to the month of a day. In January, the people above stay visible. */
function showMonth(day: Day) {
  const month = document.querySelector(`[data-day="${day}"]`)?.closest('.month');
  if (month?.previousElementSibling) month.scrollIntoView();
  else window.scrollTo(0, 0);
}

export function App() {
  const [state, setState] = useState(storedState);
  const [offline, setOffline] = useState(false);
  const [today, setToday] = useState(localToday);
  const [year, setYear] = useState(() => yearOf(today));
  // The person whose vacation is shown, or null for everyone. Remembered on this device.
  const [focus, setFocus] = useState(() => Number(localStorage.getItem(FOCUS_KEY)) || null);
  const [open, setOpen] = useState<Open | null>(null);
  // On phones, either the calendar or the list is shown.
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const install = useInstall();
  const [toast, setToast] = useState<Toast | null>(null);

  const load = useCallback(async () => {
    try {
      const shown = storedState()?.version;
      const next = await api.state();
      // An installed app may stay open for weeks, but has to fit to the server.
      const outdated = shown !== undefined && shown !== next.version;
      if (outdated && !document.querySelector('dialog[open]')) location.reload();
      setState(next);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    // Someone may have changed something on another device in the meantime.
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(localToday());
      void load();
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  const ready = (state?.people.length ?? 0) > 0;
  useEffect(() => {
    // On phones, the year is a long column.
    if (ready && matchMedia('(max-width: 620px)').matches) showMonth(localToday());
  }, [ready]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  const allPeople = state?.people;
  const allPeriods = state?.periods;
  const focused = allPeople?.find((person) => person.id === focus);
  const people = useMemo(() => (focused ? [focused] : (allPeople ?? [])), [focused, allPeople]);
  const periods = useMemo(
    () =>
      (allPeriods ?? []).filter(
        (period) =>
          yearOf(period.start) <= year &&
          yearOf(period.end) >= year &&
          (!focused || period.people.includes(focused.id)),
      ),
    [allPeriods, year, focused],
  );

  const createPeriod = useCallback(
    (start: Day, end: Day) => {
      const initial = {
        title: '',
        comment: '',
        start,
        end,
        startHalf: false,
        endHalf: false,
        people: people.map((person) => person.id),
        overtime: [],
      };
      setOpen({ kind: 'period', initial });
    },
    [people],
  );

  /** Runs a change, shows what it led to, and closes the dialog unless it failed. */
  async function change(action: () => Promise<unknown>, done: Toast | null = null) {
    try {
      await action();
      setOpen(null);
      setToast(done);
    } catch (error) {
      const code = error instanceof ApiError ? error.message : '';
      const known = t.errors[code as keyof typeof t.errors] ?? t.errors.internal;
      setToast({ text: error instanceof ApiError ? known : t.offline });
    }
    await load();
  }

  function selectPerson(id: number | null) {
    setFocus(id);
    localStorage.setItem(FOCUS_KEY, String(id ?? ''));
  }

  const savePerson = (input: PersonInput, id?: number) => change(() => api.savePerson(input, id));

  const deletePeriod = (id: string, input: PeriodInput) =>
    change(() => api.deletePeriod(id), {
      text: t.deleted(titleOf(input, language)),
      undo: () => void change(() => api.savePeriod(input, id)),
    });

  const toastView = toast && (
    <div class="toast" role="status" popover="manual" ref={showOnTop}>
      {toast.text}
      {toast.undo && (
        <button type="button" onClick={toast.undo}>
          {t.undo}
        </button>
      )}
    </div>
  );

  function planVacation() {
    const start = year === yearOf(today) ? today : dayOf(year, 1, 1);
    createPeriod(start, start);
  }

  function show(next: typeof view) {
    setView(next);
    requestAnimationFrame(() => {
      if (next === 'calendar') showMonth(today);
      else window.scrollTo(0, 0);
    });
  }

  if (!state) {
    return offline ? (
      <main class="welcome">
        <p>{t.offline}</p>
        <button type="button" class="primary" onClick={() => void load()}>
          {t.retry}
        </button>
      </main>
    ) : null;
  }

  if (state.people.length === 0) {
    return (
      <main class="welcome">
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>{t.welcome}</h1>
        <p>{t.welcomeHint}</p>
        <PersonForm year={year} others={[]} onSave={(input) => savePerson(input)} />
        {toastView}
      </main>
    );
  }

  return (
    <>
      <header class="top">
        <h1>
          <img src="/icon.svg" alt="" width="32" height="32" />
          <span>Vacday Plan</span>
        </h1>
        <nav>
          <button
            type="button"
            class="round"
            aria-label={t.previousYear}
            onClick={() => setYear(year - 1)}
          >
            <Icon name="left" />
          </button>
          <output>{year}</output>
          <button
            type="button"
            class="round"
            aria-label={t.nextYear}
            onClick={() => setYear(year + 1)}
          >
            <Icon name="right" />
          </button>
        </nav>
        <div class="actions">
          <button
            type="button"
            disabled={periods.length === 0}
            onClick={() => setOpen({ kind: 'export', periods })}
          >
            <Icon name="export" />
            <span>{t.export}</span>
          </button>
          <button type="button" class="primary" onClick={planVacation}>
            <Icon name="plus" />
            <span>{t.planVacation}</span>
          </button>
        </div>
      </header>

      {offline && (
        <p class="notice" role="status">
          {t.offlineSince(time(state.savedAt))}
        </p>
      )}

      <section class="people" aria-label={t.people}>
        {state.people.length > 1 && (
          <button
            type="button"
            class="everyone"
            aria-pressed={!focused}
            onClick={() => selectPerson(null)}
          >
            {t.everyone}
          </button>
        )}
        {state.people.map((person) => {
          const { total, planned, left, overtime } = balanceOf(person, state.periods, year);
          const pressed = focused?.id === person.id;
          return (
            <article key={person.id} class="person" data-color={person.color}>
              <button
                type="button"
                class="cover"
                aria-pressed={pressed}
                aria-label={t.show(person.name)}
                onClick={() => selectPerson(pressed ? null : person.id)}
              />
              <h2>{person.name}</h2>
              <p class="left">
                <strong class={left < 0 ? 'over' : ''}>{number(left)}</strong> {t.left}
              </p>
              <progress max={total || 1} value={Math.min(planned, total || 1)} aria-hidden="true" />
              <small>{t.plannedOf(number(planned), number(total))}</small>
              {overtime > 0 && <small>{t.overtimeHours(number(overtime))}</small>}
              <button
                type="button"
                class="round edit"
                aria-label={t.editPerson(person.name)}
                onClick={() => setOpen({ kind: 'person', person })}
              >
                <Icon name="edit" />
              </button>
            </article>
          );
        })}
        <button type="button" class="add" onClick={() => setOpen({ kind: 'person' })}>
          <Icon name="plus" />
          {t.addPerson}
        </button>
      </section>

      <main class="plan" data-view={view}>
        <aside>
          <h2>{t.planned}</h2>
          {periods.length === 0 && (
            <p class="empty">
              {t.nothingPlanned}
              <small>{t.nothingHint}</small>
            </p>
          )}
          <ul>
            {periods.map((period) => {
              const title = titleOf(period, language);
              return (
                <li key={period.id}>
                  <button
                    type="button"
                    class="entry"
                    onClick={() => setOpen({ kind: 'period', initial: period, id: period.id })}
                  >
                    <strong>{title}</strong>
                    <small>{range(period.start, period.end)}</small>
                    <span class="dots">
                      {people
                        .filter((person) => period.people.includes(person.id))
                        .map((person) => (
                          <span key={person.id} class="dot" data-color={person.color}>
                            {person.name}:{' '}
                            {period.overtime.includes(person.id)
                              ? t.overtimeHours(number(hoursOf(period, person)))
                              : cost(costOf(period, person))}
                          </span>
                        ))}
                    </span>
                  </button>
                  <button
                    type="button"
                    class="round"
                    aria-label={t.exportOne(title)}
                    title={t.export}
                    onClick={() => setOpen({ kind: 'export', periods: [period] })}
                  >
                    <Icon name="export" />
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        <YearCalendar
          key={year}
          year={year}
          today={today}
          people={people}
          periods={periods}
          onCreate={createPeriod}
          onOpen={(period) => setOpen({ kind: 'period', initial: period, id: period.id })}
        />
      </main>
      <footer class="bottom">
        <button
          type="button"
          class={state.backupProblem ? 'danger' : ''}
          onClick={() => setOpen({ kind: 'backup' })}
        >
          {state.backupProblem ? t.backupProblem : t.backups}
        </button>
        {install && (
          <button
            type="button"
            onClick={() =>
              install.kind === 'prompt' ? install.prompt() : setOpen({ kind: 'install' })
            }
          >
            {t.install}
          </button>
        )}
        <small>{state.version}</small>
      </footer>
      <nav class="tabs" aria-label={t.views}>
        <button
          type="button"
          aria-current={view === 'calendar' ? 'page' : undefined}
          onClick={() => show('calendar')}
        >
          <Icon name="calendar" />
          {t.calendar}
        </button>
        <button type="button" class="primary" aria-label={t.planVacation} onClick={planVacation}>
          <Icon name="plus" />
        </button>
        <button
          type="button"
          aria-current={view === 'list' ? 'page' : undefined}
          onClick={() => show('list')}
        >
          <Icon name="list" />
          {t.planned}
        </button>
      </nav>

      {open?.kind === 'person' && (
        <Dialog
          title={open.person ? t.editPerson(open.person.name) : t.addPerson}
          onClose={() => setOpen(null)}
        >
          <PersonForm
            year={year}
            person={open.person}
            others={state.people.filter((person) => person.id !== open.person?.id)}
            onSave={(input) => savePerson(input, open.person?.id)}
            {...(open.person
              ? {
                  onDelete: () =>
                    open.person && setOpen({ kind: 'deletePerson', person: open.person }),
                }
              : {})}
          />
        </Dialog>
      )}
      {open?.kind === 'deletePerson' && (
        <Dialog title={t.deletePersonTitle(open.person.name)} onClose={() => setOpen(null)}>
          <div class="form">
            <p>{t.deletePersonHint}</p>
            <footer>
              <button type="button" onClick={() => setOpen(null)}>
                {t.cancel}
              </button>
              <button
                type="button"
                class="danger"
                onClick={() => void change(() => api.deletePerson(open.person.id))}
              >
                {t.delete}
              </button>
            </footer>
          </div>
        </Dialog>
      )}
      {open?.kind === 'period' && (
        <Dialog title={open.id ? t.editVacation : t.planVacation} onClose={() => setOpen(null)}>
          <PeriodForm
            initial={open.initial}
            id={open.id}
            state={state}
            onSave={(input) => change(() => api.savePeriod(input, open.id))}
            {...(open.id
              ? { onDelete: () => open.id && void deletePeriod(open.id, open.initial) }
              : {})}
          />
        </Dialog>
      )}
      {open?.kind === 'export' && (
        <Dialog title={t.exportTitle} onClose={() => setOpen(null)}>
          <ExportForm state={state} periods={open.periods} onDone={() => setOpen(null)} />
        </Dialog>
      )}
      {open?.kind === 'backup' && (
        <Dialog
          title={t.backups}
          onClose={() => {
            setOpen(null);
            void load();
          }}
        >
          <BackupPanel />
        </Dialog>
      )}
      {open?.kind === 'install' && (
        <Dialog title={t.installTitle} onClose={() => setOpen(null)}>
          <div class="form">
            <ol class="steps">
              {t.installSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </Dialog>
      )}
      {toastView}
    </>
  );
}
