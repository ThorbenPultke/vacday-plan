import { describe, expect, it } from 'vitest';
import { calendarOf, noteOf } from './calendar.ts';
import type { Region } from './holidays.ts';
import type { Period, Person } from './vacation.ts';

const person = (id: number, name: string, region: Region = 'NW'): Person => ({
  id,
  name,
  color: 0,
  years: {
    2027: {
      days: 30,
      carryOver: 0,
      extra: 0,
      weeklyHours: 38.5,
      region,
      workdays: [0, 1, 2, 3, 4],
      eves: 'half',
    },
  },
});
const anna = person(1, 'Anna');
const ben = person(2, 'Ben', 'BE');

const period: Period = {
  id: '5c1b6a0e-0000-4000-8000-000000000001',
  title: 'Sea, sun; sand',
  comment: 'Ferry at 9:00\nBring C:\\tickets',
  start: '2027-05-24',
  end: '2027-05-30',
  startHalf: true,
  endHalf: false,
  people: [1, 2],
  overtime: [],
  updatedAt: Date.UTC(2027, 0, 1, 12, 30, 5, 123),
};

const unfold = (calendar: string) => calendar.replaceAll('\r\n ', '');

describe('noteOf', () => {
  it('lists the days of the selected people after the comment', () => {
    expect(noteOf({ ...period, comment: 'Hi' }, [anna, ben], 'en')).toBe(
      'Hi\n\nAnna: 3.5 vacation days\nBen: 4.5 vacation days',
    );
    expect(noteOf({ ...period, comment: '' }, [ben], 'de')).toBe('Ben: 4,5 Urlaubstage');
  });

  it('leaves out people who do not take part', () => {
    expect(noteOf({ ...period, people: [1], comment: '' }, [ben], 'en')).toBe('');
  });

  it('lists the hours of those who use overtime', () => {
    const mixed = { ...period, comment: '', overtime: [1] };
    expect(noteOf(mixed, [anna, ben], 'en')).toBe(
      'Anna: 26.95 hours of overtime\nBen: 4.5 vacation days',
    );
    expect(noteOf(mixed, [anna], 'de')).toBe('Anna: 26,95 Überstunden');
  });

  it('uses the singular for one day', () => {
    const day = {
      ...period,
      comment: '',
      start: '2027-08-02',
      end: '2027-08-02',
      startHalf: false,
    };
    expect(noteOf(day, [anna], 'en')).toBe('Anna: 1 vacation day');
    expect(noteOf(day, [anna], 'de')).toBe('Anna: 1 Urlaubstag');
  });
});

describe('calendarOf', () => {
  it('writes all-day events with an exclusive end', () => {
    const lines = unfold(calendarOf([period], [anna], 'en')).split('\r\n');
    expect(lines).toContain('DTSTART;VALUE=DATE:20270524');
    expect(lines).toContain('DTEND;VALUE=DATE:20270531');
    expect(lines).toContain('DTSTAMP:20270101T123005Z');
    expect(lines).toContain('UID:5c1b6a0e-0000-4000-8000-000000000001@vacday-plan');
  });

  it('escapes special characters and line breaks', () => {
    const lines = unfold(calendarOf([period], [anna], 'en')).split('\r\n');
    expect(lines).toContain('SUMMARY:Sea\\, sun\\; sand');
    expect(lines).toContain(
      'DESCRIPTION:Ferry at 9:00\\nBring C:\\\\tickets\\n\\nAnna: 3.5 vacation days',
    );
  });

  it('folds long lines to 75 bytes without splitting characters', () => {
    const comment = 'Grüße 🏖️ '.repeat(40).trim();
    const calendar = calendarOf([{ ...period, comment }], [], 'en');
    for (const line of calendar.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(unfold(calendar)).toContain(`DESCRIPTION:${comment}`);
  });
});
