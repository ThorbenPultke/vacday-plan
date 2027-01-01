import { daysBetween, weekdayOf, yearOf, type Day } from './dates.ts';
import { holidaysOf, type Region } from './holidays.ts';

export const DEFAULT_DAYS = 30;
export const COLORS = 8;
/** Longest period that can be planned, in days. */
export const MAX_LENGTH = 366;

export interface Allowance {
  /** Vacation days per year. */
  days: number;
  /** Days left over from the year before. */
  carryOver: number;
}

export interface PersonInput {
  name: string;
  /** Index into the color palette. */
  color: number;
  region: Region;
  /** Working days, 0 is Monday. */
  workdays: number[];
  /** Whether 24 and 31 December are free. Otherwise each costs half a vacation day. */
  evesFree: boolean;
  /** By year. Years without an entry inherit the days of the closest year before them. */
  allowances: Record<string, Allowance>;
}

export interface PeriodInput {
  title: string;
  comment: string;
  start: Day;
  end: Day;
  /** The first day is only taken off from noon. */
  startHalf: boolean;
  /** The last day is only taken off until noon. */
  endHalf: boolean;
  /** IDs of the people who take these days off. */
  people: number[];
}

export type Person = PersonInput & { id: number };
/** `updatedAt` is in milliseconds since 1970. */
export type Period = PeriodInput & { id: string; updatedAt: number };

export interface State {
  people: Person[];
  periods: Period[];
}

export type Dates = Pick<PeriodInput, 'start' | 'end' | 'startHalf' | 'endHalf'>;
export type WorkRules = Pick<PersonInput, 'region' | 'workdays' | 'evesFree'>;

export const isEve = (day: Day) => day.endsWith('-12-24') || day.endsWith('-12-31');

/** Vacation days needed to have one whole day off: 0, 0.5 or 1. */
export function costOfDay(day: Day, person: WorkRules): number {
  if (!person.workdays.includes(weekdayOf(day))) return 0;
  if (holidaysOf(yearOf(day), person.region).has(day)) return 0;
  if (isEve(day)) return person.evesFree ? 0 : 0.5;
  return 1;
}

/** Vacation days that one day of a period costs. */
export function costInPeriod(day: Day, dates: Dates, person: WorkRules): number {
  const half = (day === dates.start && dates.startHalf) || (day === dates.end && dates.endHalf);
  return Math.min(costOfDay(day, person), half ? 0.5 : 1);
}

/** Vacation days that a period costs, optionally only the part in one year. */
export function costOf(dates: Dates, person: WorkRules, year?: number): number {
  return daysBetween(dates.start, dates.end)
    .filter((day) => year === undefined || yearOf(day) === year)
    .reduce((sum, day) => sum + costInPeriod(day, dates, person), 0);
}

export function allowanceOf(person: Pick<PersonInput, 'allowances'>, year: number): Allowance {
  const exact = person.allowances[year];
  if (exact) return exact;
  const years = Object.keys(person.allowances)
    .map(Number)
    .sort((a, b) => a - b);
  const source = years.findLast((other) => other < year) ?? years[0];
  const days = source === undefined ? DEFAULT_DAYS : person.allowances[source]?.days;
  return { days: days ?? DEFAULT_DAYS, carryOver: 0 };
}

export interface Balance {
  total: number;
  planned: number;
  left: number;
}

export function balanceOf(person: Person, periods: Period[], year: number): Balance {
  const { days, carryOver } = allowanceOf(person, year);
  const planned = periods
    .filter((period) => period.people.includes(person.id))
    .reduce((sum, period) => sum + costOf(period, person, year), 0);
  return { total: days + carryOver, planned, left: days + carryOver - planned };
}

export const overlaps = (a: Dates, b: Dates) => a.start <= b.end && b.start <= a.end;

/**
 * Finds a period in which one of the people already has these days off. Days that were planned
 * twice would be counted twice.
 */
export function findConflict(
  input: PeriodInput,
  periods: Period[],
  ownId?: string,
): { period: Period; people: number[] } | null {
  for (const period of periods) {
    if (period.id === ownId || !overlaps(period, input)) continue;
    const people = period.people.filter((id) => input.people.includes(id));
    if (people.length > 0) return { period, people };
  }
  return null;
}
