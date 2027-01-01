import { daysBetween, weekdayOf, yearOf, type Day } from './dates.ts';
import { holidaysOf, type Region } from './holidays.ts';

export const DEFAULT_DAYS = 30;
export const DEFAULT_WEEKLY_HOURS = 40;
export const COLORS = 8;
/** Longest period that can be planned, in days. */
export const MAX_LENGTH = 366;

/** What 24 and 31 December cost: nothing, half a vacation day, or a whole one. */
export const eveRules = ['free', 'half', 'work'] as const;
export type EveRule = (typeof eveRules)[number];

export interface YearRules {
  /** Vacation days per year. */
  days: number;
  /** Days left over from the year before. */
  carryOver: number;
  /** Special leave: more days, only in this year. */
  extra: number;
  region: Region;
  /** Working days, 0 is Monday. */
  workdays: number[];
  /** Spread evenly over the working days, to tell how much overtime a day off needs. */
  weeklyHours: number;
  eves: EveRule;
}

export interface PersonInput {
  name: string;
  /** Index into the color palette. */
  color: number;
  /** At least one year. The others follow from it, see `rulesOf`. */
  years: Record<string, YearRules>;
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
  /** Those of them who use overtime instead of vacation days. */
  overtime: number[];
}

export type Person = PersonInput & { id: number };
/** `updatedAt` is in milliseconds since 1970. */
export type Period = PeriodInput & { id: string; updatedAt: number };

export interface State {
  people: Person[];
  periods: Period[];
}

export type Dates = Pick<PeriodInput, 'start' | 'end' | 'startHalf' | 'endHalf'>;
type Years = Pick<PersonInput, 'years'>;

const EVE_COST: Record<EveRule, number> = { free: 0, half: 0.5, work: 1 };

/**
 * The rules of one year. Years without an entry take over those of the closest year before them,
 * or else of the first year, but no leftover days and no special leave.
 */
export function rulesOf({ years }: Years, year: number): YearRules {
  const exact = years[year];
  if (exact) return exact;
  const known = Object.keys(years)
    .map(Number)
    .sort((a, b) => a - b);
  const source = years[known.findLast((other) => other < year) ?? known[0] ?? ''];
  if (!source) throw new Error('A person needs the rules of at least one year');
  return { ...source, carryOver: 0, extra: 0 };
}

/** Changes the rules from one year on. What earlier years cost stays as it was. */
export function withRules({ years }: Years, year: number, rules: YearRules): PersonInput['years'] {
  const known = Object.keys(years).map(Number);
  const earlier =
    known.length > 0 && !known.some((other) => other < year)
      ? { [year - 1]: rulesOf({ years }, year - 1) }
      : {};
  return { ...earlier, ...years, [year]: rules };
}

/** Working days needed to have one whole day off: 0, 0.5 or 1. */
export function costOfDay(day: Day, person: Years): number {
  const { workdays, region, eves } = rulesOf(person, yearOf(day));
  if (!workdays.includes(weekdayOf(day))) return 0;
  if (holidaysOf(yearOf(day), region).has(day)) return 0;
  return day.endsWith('-12-24') || day.endsWith('-12-31') ? EVE_COST[eves] : 1;
}

/** Working days that one day of a period costs. */
export function costInPeriod(day: Day, dates: Dates, person: Years): number {
  const half = (day === dates.start && dates.startHalf) || (day === dates.end && dates.endHalf);
  return Math.min(costOfDay(day, person), half ? 0.5 : 1);
}

const daysIn = (dates: Dates, year?: number) =>
  daysBetween(dates.start, dates.end).filter((day) => year === undefined || yearOf(day) === year);

/** Working days that a period costs, optionally only the part in one year. */
export function costOf(dates: Dates, person: Years, year?: number): number {
  return daysIn(dates, year).reduce((sum, day) => sum + costInPeriod(day, dates, person), 0);
}

/** Hours of overtime that a period costs if it takes no vacation days. */
export function hoursOf(dates: Dates, person: Years, year?: number): number {
  return daysIn(dates, year).reduce((sum, day) => {
    const { weeklyHours, workdays } = rulesOf(person, yearOf(day));
    return sum + (costInPeriod(day, dates, person) * weeklyHours) / workdays.length;
  }, 0);
}

export interface Balance {
  total: number;
  planned: number;
  left: number;
  /** Planned hours of overtime. They do not count as vacation. */
  overtime: number;
}

export function balanceOf(person: Person, periods: Period[], year: number): Balance {
  const { days, carryOver, extra } = rulesOf(person, year);
  const total = days + carryOver + extra;
  let planned = 0;
  let overtime = 0;
  for (const period of periods) {
    if (period.overtime.includes(person.id)) overtime += hoursOf(period, person, year);
    else if (period.people.includes(person.id)) planned += costOf(period, person, year);
  }
  return { total, planned, left: total - planned, overtime };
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
