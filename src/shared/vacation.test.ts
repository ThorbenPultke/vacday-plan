import { describe, expect, it } from 'vitest';
import {
  balanceOf,
  costOf,
  findConflict,
  hoursOf,
  rulesOf,
  withRules,
  type Dates,
  type Period,
  type Person,
  type YearRules,
} from './vacation.ts';

const anna: Person = {
  id: 1,
  name: 'Anna',
  color: 0,
  years: {
    2027: {
      days: 30,
      carryOver: 2.5,
      extra: 0,
      weeklyHours: 40,
      region: 'NW',
      workdays: [0, 1, 2, 3, 4],
      eves: 'half',
    },
  },
};
const rules = rulesOf(anna, 2027);
const annaWith = (change: Partial<YearRules>) => ({ years: { 2027: { ...rules, ...change } } });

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
  overtime: [],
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
    expect(costOf(week, annaWith({ region: 'BE' }))).toBe(5);
  });

  it('counts the eves as half days, not at all, or as whole days', () => {
    // 24 December is a Friday, as is 31 December.
    const christmas = dates('2027-12-24', '2027-12-31');
    expect(costOf(christmas, anna)).toBe(5);
    expect(costOf(christmas, annaWith({ eves: 'free' }))).toBe(4);
    expect(costOf(christmas, annaWith({ eves: 'work' }))).toBe(6);
  });

  it('counts nothing for eves on a weekend', () => {
    expect(costOf(dates('2028-12-24', '2028-12-24'), anna)).toBe(0);
  });

  it('only counts working days of part-time workers', () => {
    expect(costOf(dates('2027-08-02', '2027-08-15'), annaWith({ workdays: [0, 1, 2] }))).toBe(6);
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

describe('hoursOf', () => {
  it('spreads the weekly hours over the working days', () => {
    const week = dates('2027-08-02', '2027-08-08');
    expect(hoursOf(week, anna)).toBe(40);
    expect(hoursOf(week, annaWith({ weeklyHours: 38.5 }))).toBeCloseTo(38.5);
    const partTime = annaWith({ weeklyHours: 24, workdays: [0, 1, 2] });
    expect(hoursOf(dates('2027-08-02', '2027-08-03'), partTime)).toBe(16);
  });

  it('needs half the hours for half days, and none for free ones', () => {
    expect(hoursOf(dates('2027-08-02', '2027-08-02', { startHalf: true }), anna)).toBe(4);
    expect(hoursOf(dates('2027-12-24', '2027-12-26'), anna)).toBe(4);
  });

  it('uses the hours of each year', () => {
    const person = { years: { 2027: rules, 2028: { ...rules, weeklyHours: 20 } } };
    const turn = dates('2027-12-30', '2028-01-04');
    // Thursday and half of Friday, then Monday and Tuesday.
    expect(hoursOf(turn, person, 2027)).toBe(12);
    expect(hoursOf(turn, person, 2028)).toBe(8);
    expect(hoursOf(turn, person)).toBe(20);
  });
});

describe('balanceOf', () => {
  it('subtracts planned days of this person and year', () => {
    const periods = [
      period('2027-08-02', '2027-08-06'),
      period('2027-09-06', '2027-09-10', [2], 'b'),
      period('2028-08-07', '2028-08-11', [1], 'c'),
    ];
    expect(balanceOf(anna, periods, 2027)).toEqual({
      total: 32.5,
      planned: 5,
      left: 27.5,
      overtime: 0,
    });
  });

  it('adds special leave, and keeps overtime apart from vacation days', () => {
    const person = { ...anna, ...annaWith({ extra: 2 }) };
    const periods = [
      period('2027-08-02', '2027-08-06'),
      { ...period('2027-09-06', '2027-09-07', [1], 'b'), overtime: [1] },
    ];
    expect(balanceOf(person, periods, 2027)).toEqual({
      total: 34.5,
      planned: 5,
      left: 29.5,
      overtime: 16,
    });
    expect(balanceOf(person, periods, 2028).total).toBe(30);
  });
});

describe('rulesOf', () => {
  it('takes over the closest year before, but no leftover days', () => {
    const at2026 = { ...rules, days: 28, carryOver: 1 };
    const at2028 = { ...rules, days: 32, carryOver: 3, region: 'BE' as const };
    const person = { years: { 2026: at2026, 2028: at2028 } };
    expect(rulesOf(person, 2027)).toEqual({ ...at2026, carryOver: 0 });
    expect(rulesOf(person, 2028)).toEqual(at2028);
    expect(rulesOf(person, 2030)).toEqual({ ...at2028, carryOver: 0 });
    expect(rulesOf(person, 2020)).toEqual({ ...at2026, carryOver: 0 });
  });
});

describe('withRules', () => {
  const turn = dates('2026-12-21', '2027-12-31');
  const change = { ...rules, region: 'BE' as const, eves: 'free' as const, workdays: [0, 1] };

  it('leaves all earlier years as they were, and applies to later ones', () => {
    const changed = { years: withRules(anna, 2027, change) };
    for (const year of [2020, 2025, 2026]) {
      const whole = dates(`${year}-01-01`, `${year}-12-31`);
      expect(costOf(whole, changed)).toBe(costOf(whole, anna));
    }
    expect(costOf(turn, changed, 2026)).toBe(costOf(turn, anna, 2026));
    expect(costOf(turn, changed, 2027)).not.toBe(costOf(turn, anna, 2027));
    expect(rulesOf(changed, 2029)).toMatchObject({ region: 'BE', eves: 'free' });
  });

  it('keeps later years with rules of their own', () => {
    const years = { ...anna.years, 2028: rules };
    expect(rulesOf({ years: withRules({ years }, 2027, change) }, 2028)).toEqual(rules);
  });

  it('starts with one year for a new person', () => {
    expect(withRules({ years: {} }, 2027, rules)).toEqual({ 2027: rules });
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
