/** A calendar day as YYYY-MM-DD. Strings of this form sort by date and have no time zone. */
export type Day = string;

const DAY_MS = 86_400_000;

const toMs = (day: Day) => Date.parse(`${day}T00:00:00Z`);
const fromMs = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = toMs(value);
  return !Number.isNaN(ms) && fromMs(ms) === value;
}

export const dayOf = (year: number, month: number, date: number): Day =>
  fromMs(Date.UTC(year, month - 1, date));

export const addDays = (day: Day, count: number): Day => fromMs(toMs(day) + count * DAY_MS);

export const yearOf = (day: Day) => Number(day.slice(0, 4));

/** 0 is Monday, 6 is Sunday. */
export const weekdayOf = (day: Day) => (new Date(toMs(day)).getUTCDay() + 6) % 7;

/** Number of days from start to end, both included. */
export const lengthOf = (start: Day, end: Day) => (toMs(end) - toMs(start)) / DAY_MS + 1;

export const daysBetween = (start: Day, end: Day): Day[] =>
  Array.from({ length: Math.max(0, lengthOf(start, end)) }, (_, index) => addDays(start, index));
