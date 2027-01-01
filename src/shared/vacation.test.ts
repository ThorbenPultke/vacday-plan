import { describe, expect, it } from 'vitest';
import {
  allowanceOf,
  balanceOf,
  costOf,
  findConflict,
  type Dates,
  type Period,
  type Person,
} from './vacation.ts';

const anna: Person = {
  id: 1,
  name: 'Anna',
  color: 0,
  region: 'NW',
  workdays: [0, 1, 2, 3, 4],
  evesFree: false,
  allowances: { 2027: { days: 30, carryOver: 2.5 } },
};

const dates = (start: string, end: string, half: Partial<Dates> = {}): Dates => ({
  start,
  end,
  startHalf: false,
  endHalf: false,
  ...half,
});

const period = (start: string, end: string, people = [1], id = 'a'): Period => ({
  ...dates(start, end),
  id,
  title: '',
  comment: '',
  people,
  updatedAt: 0,
});

describe('costOf', () => {
  it('leaves out weekends', () => {
    expect(costOf(dates('2027-08-02', '2027-08-15'), anna)).toBe(10);
  });

  it('leaves out public holidays of the state', () => {
    // Corpus Christi is on Thursday, 27 May.
    const week = dates('2027-05-24', '2027-05-30');
    expect(costOf(week, anna)).toBe(4);
    expect(costOf(week, { ...anna, region: 'BE' })).toBe(5);
  });

  it('counts the eves as half days, or not at all', () => {
    // 24 December is a Friday, as is 31 December.
    const christmas = dates('2027-12-24', '2027-12-31');
    expect(costOf(christmas, anna)).toBe(5);
    expect(costOf(christmas, { ...anna, evesFree: true })).toBe(4);
  });

  it('counts nothing for eves on a weekend', () => {
    expect(costOf(dates('2028-12-24', '2028-12-24'), anna)).toBe(0);
  });

  it('only counts working days of part-time workers', () => {
    expect(costOf(dates('2027-08-02', '2027-08-15'), { ...anna, workdays: [0, 1, 2] })).toBe(6);
  });

  it('counts half first and last days', () => {
    const half = { startHalf: true, endHalf: true };
    expect(costOf(dates('2027-08-02', '2027-08-06', half), anna)).toBe(4);
    expect(costOf(dates('2027-08-02', '2027-08-02', { startHalf: true }), anna)).toBe(0.5);
    // A half day on a weekend saves nothing, and an eve stays half a day.
    expect(costOf(dates('2027-08-01', '2027-08-06', { startHalf: true }), anna)).toBe(5);
    expect(costOf(dates('2027-12-24', '2027-12-24', { startHalf: true }), anna)).toBe(0.5);
  });

  it('splits a period between years', () => {
    const turn = dates('2027-12-27', '2028-01-07');
    expect(costOf(turn, anna, 2027)).toBe(4.5);
    expect(costOf(turn, anna, 2028)).toBe(5);
    expect(costOf(turn, anna)).toBe(9.5);
  });
});

describe('balanceOf', () => {
  it('subtracts planned days of this person and year', () => {
    const periods = [
      period('2027-08-02', '2027-08-06'),
      period('2027-09-06', '2027-09-10', [2], 'b'),
      period('2028-08-07', '2028-08-11', [1], 'c'),
    ];
    expect(balanceOf(anna, periods, 2027)).toEqual({ total: 32.5, planned: 5, left: 27.5 });
  });
});

describe('allowanceOf', () => {
  it('inherits the days of the closest year before, but no leftover days', () => {
    const person = {
      allowances: { 2026: { days: 28, carryOver: 1 }, 2028: { days: 32, carryOver: 3 } },
    };
    expect(allowanceOf(person, 2027)).toEqual({ days: 28, carryOver: 0 });
    expect(allowanceOf(person, 2028)).toEqual({ days: 32, carryOver: 3 });
    expect(allowanceOf(person, 2030)).toEqual({ days: 32, carryOver: 0 });
    expect(allowanceOf(person, 2020)).toEqual({ days: 28, carryOver: 0 });
  });

  it('is 30 days without any entry', () => {
    expect(allowanceOf({ allowances: {} }, 2027)).toEqual({ days: 30, carryOver: 0 });
  });
});

describe('findConflict', () => {
  const planned = [period('2027-08-02', '2027-08-06', [1, 2])];

  it('finds days that a person has planned already', () => {
    expect(findConflict(period('2027-08-06', '2027-08-09', [2, 3]), planned)?.people).toEqual([2]);
  });

  it('accepts other days, other people and the period itself', () => {
    expect(findConflict(period('2027-08-07', '2027-08-09', [1]), planned)).toBeNull();
    expect(findConflict(period('2027-08-02', '2027-08-06', [3]), planned)).toBeNull();
    expect(findConflict(period('2027-08-03', '2027-08-06', [1]), planned, 'a')).toBeNull();
  });
});
