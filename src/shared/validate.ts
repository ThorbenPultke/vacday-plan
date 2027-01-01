import { CLIENT_ID, CLIENT_SECRET, type CloudConnect } from './backup.ts';
import { isDay, lengthOf, yearOf } from './dates.ts';
import { regions, type Region } from './holidays.ts';
import {
  COLORS,
  MAX_LENGTH,
  eveRules,
  type EveRule,
  type YearRules,
  type PeriodInput,
  type PersonInput,
} from './vacation.ts';

export class InvalidInput extends Error {}

function check(condition: unknown, field: string): asserts condition {
  if (!condition) throw new InvalidInput(field);
}

function record(value: unknown, field: string): Record<string, unknown> {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), field);
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, max: number, required = false): string {
  check(typeof value === 'string', field);
  const trimmed = value.trim();
  check(trimmed.length <= max && (!required || trimmed.length > 0), field);
  return trimmed;
}

function bool(value: unknown, field: string): boolean {
  check(typeof value === 'boolean', field);
  return value;
}

/** Vacation days come in halves. */
function halves(value: unknown, field: string): number {
  check(typeof value === 'number' && value >= 0 && value <= 366 && value % 0.5 === 0, field);
  return value;
}

/** More than none, as overtime is measured by them. */
function hours(value: unknown, field: string): number {
  check(typeof value === 'number' && value >= 1 && value <= 100, field);
  return value;
}

function integers(value: unknown, field: string, max: number): number[] {
  check(Array.isArray(value), field);
  const unique = [...new Set(value as unknown[])];
  check(
    unique.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max),
    field,
  );
  return (unique as number[]).sort((a, b) => a - b);
}

function parseRules(value: unknown): YearRules {
  const rules = record(value, 'years');
  check(regions.includes(rules.region as Region), 'region');
  check(eveRules.includes(rules.eves as EveRule), 'eves');
  const workdays = integers(rules.workdays, 'workdays', 6);
  check(workdays.length > 0, 'workdays');
  return {
    days: halves(rules.days, 'days'),
    carryOver: halves(rules.carryOver, 'carryOver'),
    extra: halves(rules.extra, 'extra'),
    region: rules.region as Region,
    workdays,
    weeklyHours: hours(rules.weeklyHours, 'weeklyHours'),
    eves: rules.eves as EveRule,
  };
}

export function parsePerson(body: unknown): PersonInput {
  const input = record(body, 'body');
  const years: Record<string, YearRules> = {};
  for (const [year, value] of Object.entries(record(input.years, 'years'))) {
    check(/^\d{4}$/.test(year), 'years');
    years[year] = parseRules(value);
  }
  check(Object.keys(years).length > 0, 'years');
  const color = input.color as number;
  check(Number.isInteger(color) && color >= 0 && color < COLORS, 'color');
  return { name: text(input.name, 'name', 40, true), color, years };
}

export function parsePeriod(body: unknown): PeriodInput {
  const input = record(body, 'body');
  const { start, end } = input;
  check(isDay(start) && yearOf(start) >= 2000 && yearOf(start) <= 2100, 'start');
  check(isDay(end) && end >= start && lengthOf(start, end) <= MAX_LENGTH, 'end');
  const startHalf = bool(input.startHalf, 'startHalf');
  const endHalf = bool(input.endHalf, 'endHalf');
  // Off from noon and until noon of the same day would be no time off at all.
  check(start !== end || !(startHalf && endHalf), 'endHalf');
  const people = integers(input.people, 'people', Number.MAX_SAFE_INTEGER);
  check(people.length > 0, 'people');
  const overtime = integers(input.overtime, 'overtime', Number.MAX_SAFE_INTEGER);
  check(
    overtime.every((id) => people.includes(id)),
    'overtime',
  );
  return {
    title: text(input.title, 'title', 80),
    comment: text(input.comment, 'comment', 2000),
    start,
    end,
    startHalf,
    endHalf,
    people,
    overtime,
  };
}

export function parseConnect(body: unknown): CloudConnect {
  const { clientId, clientSecret } = record(body, 'body');
  check(typeof clientId === 'string' && CLIENT_ID.test(clientId), 'clientId');
  if (clientSecret === undefined) return { clientId };
  check(typeof clientSecret === 'string' && CLIENT_SECRET.test(clientSecret), 'clientSecret');
  return { clientId, clientSecret };
}
