import { useState } from 'preact/hooks';
import { calendarOf, noteOf, titleOf } from '../shared/calendar.ts';
import type { Period, State } from '../shared/vacation.ts';
import { language, range, t } from './i18n.ts';
import { isInstalled } from './install.tsx';
import { Pill, toggle } from './ui.tsx';

interface Props {
  state: State;
  /** Periods to choose from. All are selected at first. */
  periods: Period[];
  onDone: () => void;
}

/** People left out of the notes, remembered on this device for the next export. */
const STORAGE_KEY = 'vacday.leftOut';
const readLeftOut = () => (localStorage.getItem(STORAGE_KEY) ?? '').split(',').map(Number);

export function ExportForm({ state, periods, onDone }: Props) {
  const [periodIds, setPeriodIds] = useState(periods.map((period) => period.id));
  const [people, setPeople] = useState(() => {
    const leftOut = readLeftOut();
    return state.people.map(({ id }) => id).filter((id) => !leftOut.includes(id));
  });

  const selected = periods.filter((period) => periodIds.includes(period.id));
  const first = selected[0];
  const named = state.people.filter((person) => people.includes(person.id));
  const query = new URLSearchParams({
    periods: periodIds.join(','),
    people: people.join(','),
    lang: language,
  });

  function setSelectedPeople(ids: number[]) {
    setPeople(ids);
    const leftOut = state.people.map(({ id }) => id).filter((id) => !ids.includes(id));
    localStorage.setItem(STORAGE_KEY, leftOut.join(','));
  }

  /**
   * On iPhones, an installed app has no way back from an opened file, so the file goes to the
   * share sheet instead. Where files like this cannot be shared, the link downloads it.
   */
  function exportFile(event: Event) {
    const calendar = calendarOf(selected, named, language);
    const file = new File([calendar], 'vacation.ics', { type: 'text/calendar' });
    if (isInstalled() && navigator.canShare?.({ files: [file] })) {
      event.preventDefault();
      // Fails when the user closes the share sheet.
      navigator.share({ files: [file] }).then(onDone, () => undefined);
    } else onDone();
  }

  return (
    <div class="form">
      <fieldset>
        <legend>{t.exportPeople}</legend>
        <div class="pills">
          {state.people.map((person) => (
            <Pill
              key={person.id}
              color={person.color}
              checked={people.includes(person.id)}
              onChange={() => setSelectedPeople(toggle(people, person.id))}
            >
              {person.name}
            </Pill>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t.exportPeriods}</legend>
        {periods.map((period) => (
          <label key={period.id} class="check">
            <input
              type="checkbox"
              checked={periodIds.includes(period.id)}
              onChange={() => setPeriodIds(toggle(periodIds, period.id))}
            />
            <span>
              {titleOf(period, language)} <small>{range(period.start, period.end)}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {first && (
        <div class="field">
          {t.preview}
          <p class="note">{noteOf(first, named, language) || t.emptyNote}</p>
        </div>
      )}
      <footer>
        <small>{t.exportHint}</small>
        {first ? (
          <a class="button primary" href={`/api/calendar.ics?${query}`} onClick={exportFile}>
            {t.download}
          </a>
        ) : (
          <button class="primary" disabled>
            {t.download}
          </button>
        )}
      </footer>
    </div>
  );
}
