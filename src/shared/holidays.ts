import { addDays, dayOf, weekdayOf, type Day } from './dates.ts';

/**
 * German states, plus variants for places with an additional holiday of their own.
 * "none" is for people who do not work in Germany.
 */
export const regions = [
  'BW',
  'BY',
  'BY-ASSUMPTION',
  'BY-AUGSBURG',
  'BE',
  'BB',
  'HB',
  'HH',
  'HE',
  'MV',
  'NI',
  'NW',
  'RP',
  'SL',
  'SN',
  'SN-CATHOLIC',
  'ST',
  'SH',
  'TH',
  'TH-CATHOLIC',
  'none',
] as const;
export type Region = (typeof regions)[number];

export type Holiday =
  | 'newYear'
  | 'epiphany'
  | 'womensDay'
  | 'goodFriday'
  | 'easterSunday'
  | 'easterMonday'
  | 'labourDay'
  | 'liberationDay'
  | 'ascension'
  | 'whitSunday'
  | 'whitMonday'
  | 'corpusChristi'
  | 'uprisingDay'
  | 'peaceFestival'
  | 'assumption'
  | 'childrensDay'
  | 'germanUnity'
  | 'reformation'
  | 'allSaints'
  | 'repentance'
  | 'christmasDay'
  | 'boxingDay';

/** Gregorian Easter Sunday (Meeus/Jones/Butcher). */
function easterOf(year: number): Day {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return dayOf(year, Math.floor(n / 31), (n % 31) + 1);
}

function compute(year: number, region: Region): Map<Day, Holiday> {
  const result = new Map<Day, Holiday>();
  if (region === 'none') return result;

  const state = region.slice(0, 2);
  const easter = easterOf(year);
  const inState = (...states: string[]) => states.includes(state);
  const add = (holiday: Holiday, day: Day, applies = true) => {
    if (applies) result.set(day, holiday);
  };

  add('newYear', dayOf(year, 1, 1));
  add('epiphany', dayOf(year, 1, 6), inState('BW', 'BY', 'ST'));
  add(
    'womensDay',
    dayOf(year, 3, 8),
    (inState('BE') && year >= 2019) || (inState('MV') && year >= 2023),
  );
  add('goodFriday', addDays(easter, -2));
  add('easterSunday', easter, inState('BB'));
  add('easterMonday', addDays(easter, 1));
  add('labourDay', dayOf(year, 5, 1));
  add('liberationDay', dayOf(year, 5, 8), inState('BE') && year === 2025);
  add('whitSunday', addDays(easter, 49), inState('BB'));
  add('whitMonday', addDays(easter, 50));
  add(
    'corpusChristi',
    addDays(easter, 60),
    inState('BW', 'BY', 'HE', 'NW', 'RP', 'SL') ||
      region === 'SN-CATHOLIC' ||
      region === 'TH-CATHOLIC',
  );
  add('uprisingDay', dayOf(year, 6, 17), inState('BE') && year === 2028);
  add('peaceFestival', dayOf(year, 8, 8), region === 'BY-AUGSBURG');
  add(
    'assumption',
    dayOf(year, 8, 15),
    inState('SL') || region === 'BY-ASSUMPTION' || region === 'BY-AUGSBURG',
  );
  add('childrensDay', dayOf(year, 9, 20), inState('TH') && year >= 2019);
  add('germanUnity', dayOf(year, 10, 3));
  add(
    'reformation',
    dayOf(year, 10, 31),
    year === 2017 ||
      inState('BB', 'MV', 'SN', 'ST', 'TH') ||
      (inState('HB', 'HH', 'NI', 'SH') && year >= 2018),
  );
  add('allSaints', dayOf(year, 11, 1), inState('BW', 'BY', 'NW', 'RP', 'SL'));
  // The Wednesday before 23 November.
  const november22 = dayOf(year, 11, 22);
  add('repentance', addDays(november22, -((weekdayOf(november22) + 5) % 7)), inState('SN'));
  add('christmasDay', dayOf(year, 12, 25));
  add('boxingDay', dayOf(year, 12, 26));
  // Added last, so that it wins on the rare years in which it falls on another holiday.
  add('ascension', addDays(easter, 39));
  return result;
}

const cache = new Map<string, Map<Day, Holiday>>();

export function holidaysOf(year: number, region: Region): ReadonlyMap<Day, Holiday> {
  const key = `${year} ${region}`;
  let holidays = cache.get(key);
  if (!holidays) cache.set(key, (holidays = compute(year, region)));
  return holidays;
}
