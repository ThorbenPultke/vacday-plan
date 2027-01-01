import { addDays } from './dates.ts';
import { costOf, hoursOf, type Period, type Person } from './vacation.ts';

export const languages = ['en', 'de'] as const;
export type Language = (typeof languages)[number];

const words = {
  en: {
    vacation: 'Vacation',
    days: (n: number, text: string) => `${text} vacation day${n === 1 ? '' : 's'}`,
    hours: (n: number, text: string) => `${text} hour${n === 1 ? '' : 's'} of overtime`,
  },
  de: {
    vacation: 'Urlaub',
    days: (n: number, text: string) => `${text} Urlaubstag${n === 1 ? '' : 'e'}`,
    hours: (n: number, text: string) => `${text} Überstunde${n === 1 ? '' : 'n'}`,
  },
};

/** Days come in halves, but hours per day can have many decimals. */
export const formatNumber = (count: number, language: Language) =>
  count.toLocaleString(language === 'de' ? 'de-DE' : 'en-GB', { maximumFractionDigits: 2 });

export const titleOf = (period: Pick<Period, 'title'>, language: Language) =>
  period.title || words[language].vacation;

/** The note of a calendar entry: the comment, then the days or overtime of each selected person. */
export function noteOf(period: Period, people: Person[], language: Language): string {
  const lines = people
    .filter((person) => period.people.includes(person.id))
    .map((person) => {
      const unit = period.overtime.includes(person.id) ? 'hours' : 'days';
      const count = (unit === 'hours' ? hoursOf : costOf)(period, person);
      return `${person.name}: ${words[language][unit](count, formatNumber(count, language))}`;
    });
  return [period.comment, lines.join('\n')].filter(Boolean).join('\n\n');
}

const escape = (value: string) =>
  value.replace(/[\\;,]/g, (character) => `\\${character}`).replace(/\r\n|\r|\n/g, '\\n');

/** Lines may have at most 75 bytes; longer ones continue after a line break and a space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let result = '';
  let size = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > 75) {
      result += '\r\n ';
      size = 1;
    }
    result += character;
    size += bytes;
  }
  return result;
}

const compact = (day: string) => day.replaceAll('-', '');
const timestamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');

const EPOCH = Date.UTC(2020, 0, 1);

/** An iCalendar file (RFC 5545). `people` are those whose days appear in the notes. */
export function calendarOf(periods: Period[], people: Person[], language: Language): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//vacday-plan//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const period of periods) {
    const note = noteOf(period, people, language);
    lines.push(
      'BEGIN:VEVENT',
      // Stays the same between exports, so that calendars can recognise the entry.
      `UID:${period.id}@vacday-plan`,
      // Grows with every change. Seconds since 2020, as it has to fit into 32 bits.
      `SEQUENCE:${Math.max(0, Math.floor((period.updatedAt - EPOCH) / 1000))}`,
      `DTSTAMP:${timestamp(period.updatedAt)}`,
      `DTSTART;VALUE=DATE:${compact(period.start)}`,
      // The end of an all-day event is the day after it.
      `DTEND;VALUE=DATE:${compact(addDays(period.end, 1))}`,
      `SUMMARY:${escape(titleOf(period, language))}`,
      ...(note ? [`DESCRIPTION:${escape(note)}`] : []),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map((line) => `${fold(line)}\r\n`).join('');
}
