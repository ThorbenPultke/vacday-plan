import { isDay, lengthOf, yearOf } from './dates.ts';
import { regions, type Region } from './holidays.ts';
import {
  COLORS,
  MAX_LENGTH,
  type Allowance,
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

function integers(value: unknown, field: string, max: number): number[] {
  check(Array.isArray(value), field);
  const unique = [...new Set(value as unknown[])];
  check(
    unique.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max),
    field,
  );
  return (unique as number[]).sort((a, b) => a - b);
}

export function parsePerson(body: unknown): PersonInput {
  const input = record(body, 'body');
  const allowances: Record<string, Allowance> = {};
  for (const [year, value] of Object.entries(record(input.allowances, 'allowances'))) {
    check(/^\d{4}$/.test(year), 'allowances');
    const { days, carryOver } = record(value, 'allowances');
    allowances[year] = { days: halves(days, 'days'), carryOver: halves(carryOver, 'carryOver') };
  }
  check(regions.includes(input.region as Region), 'region');
  const workdays = integers(input.workdays, 'workdays', 6);
  check(workdays.length > 0, 'workdays');
  check(
    Number.isInteger(input.color) &&
      (input.color as number) >= 0 &&
      (input.color as number) < COLORS,
    'color',
  );
  return {
    name: text(input.name, 'name', 40, true),
    color: input.color as number,
    region: input.region as Region,
    workdays,
    evesFree: bool(input.evesFree, 'evesFree'),
    allowances,
  };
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
  return {
    title: text(input.title, 'title', 80),
    comment: text(input.comment, 'comment', 2000),
    start,
    end,
    startHalf,
    endHalf,
    people,
  };
}
