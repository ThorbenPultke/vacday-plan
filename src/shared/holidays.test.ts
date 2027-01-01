import { describe, expect, it } from 'vitest';
import { holidaysOf, regions } from './holidays.ts';

const dayOf = (year: number, region: (typeof regions)[number], holiday: string) =>
  [...holidaysOf(year, region)].find(([, name]) => name === holiday)?.[0];

describe('holidaysOf', () => {
  it.each([
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2027, '2027-03-28'],
    [2038, '2038-04-25'],
  ])('finds Easter in %i', (year, easter) => {
    expect(dayOf(year, 'BB', 'easterSunday')).toBe(easter);
  });

  it('finds the days that depend on Easter', () => {
    expect(dayOf(2027, 'NW', 'goodFriday')).toBe('2027-03-26');
    expect(dayOf(2027, 'NW', 'ascension')).toBe('2027-05-06');
    expect(dayOf(2027, 'NW', 'whitMonday')).toBe('2027-05-17');
    expect(dayOf(2027, 'NW', 'corpusChristi')).toBe('2027-05-27');
  });

  it('finds the Wednesday before 23 November', () => {
    expect(dayOf(2026, 'SN', 'repentance')).toBe('2026-11-18');
    expect(dayOf(2027, 'SN', 'repentance')).toBe('2027-11-17');
    expect(dayOf(2028, 'SN', 'repentance')).toBe('2028-11-22');
  });

  it('knows holidays of single states and places', () => {
    expect(dayOf(2027, 'BY', 'assumption')).toBeUndefined();
    expect(dayOf(2027, 'BY-ASSUMPTION', 'assumption')).toBe('2027-08-15');
    expect(dayOf(2027, 'BY-AUGSBURG', 'peaceFestival')).toBe('2027-08-08');
    expect(dayOf(2027, 'TH', 'childrensDay')).toBe('2027-09-20');
    expect(dayOf(2027, 'HE', 'reformation')).toBeUndefined();
  });

  it('has no holidays outside Germany', () => {
    expect(holidaysOf(2027, 'none').size).toBe(0);
  });

  it('never treats the eves as holidays', () => {
    for (const region of regions) {
      expect(holidaysOf(2027, region).has('2027-12-24')).toBe(false);
      expect(holidaysOf(2027, region).has('2027-12-31')).toBe(false);
    }
  });
});
