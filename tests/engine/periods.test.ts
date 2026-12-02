import { describe, expect, it } from 'vitest';
import { periodOf, periodsBetween, shiftPeriod, subPeriods, trailing, yearEarlier } from '../../src/engine/periods';

const at = (y: number, m: number, d = 1, h = 0) => Date.UTC(y, m - 1, d, h);

describe('periodOf', () => {
  it('finds the month, with its bounds and names', () => {
    const p = periodOf('month', at(2026, 11, 19, 15));
    expect([p.start, p.end]).toEqual([at(2026, 11), at(2026, 12)]);
    expect([p.label, p.shortLabel]).toEqual(['November 2026', 'Nov ’26']);
  });

  it('names quarters by the calendar when the year starts on a quarter boundary', () => {
    const p = periodOf('quarter', at(2026, 11, 19), 7);
    expect([p.start, p.end, p.label]).toEqual([at(2026, 10), at(2027, 1), 'Q4 2026']);
    expect(periodOf('quarter', at(2026, 7, 1), 7).label).toBe('Q3 2026');
    expect(periodOf('quarter', at(2026, 3, 31, 23), 1).label).toBe('Q1 2026');
  });

  it('names quarters by their months when the year starts elsewhere', () => {
    const p = periodOf('quarter', at(2026, 9, 15), 8);
    expect([p.start, p.end, p.label]).toEqual([at(2026, 8), at(2026, 11), 'Aug to Oct 2026']);
    expect(periodOf('quarter', at(2027, 1, 15), 8).label).toBe('Nov 2026 to Jan 2027');
  });

  it('runs the year from its start month', () => {
    const school = periodOf('year', at(2026, 11, 19), 7);
    expect([school.start, school.end, school.label]).toEqual([at(2026, 7), at(2027, 7), '2026–27']);
    expect(periodOf('year', at(2026, 6, 30, 23), 7).label).toBe('2025–26');
    const calendar = periodOf('year', at(2026, 11, 19), 1);
    expect([calendar.start, calendar.end, calendar.label]).toEqual([at(2026, 1), at(2027, 1), '2026']);
  });

  it('finds the day', () => {
    const p = periodOf('day', at(2026, 11, 12, 16));
    expect([p.start, p.end, p.label, p.shortLabel]).toEqual([at(2026, 11, 12), at(2026, 11, 13), '12 November 2026', '12']);
  });
});

describe('moving between periods', () => {
  it('steps across year ends', () => {
    expect(shiftPeriod(periodOf('month', at(2026, 12)), 1).label).toBe('January 2027');
    expect(shiftPeriod(periodOf('month', at(2026, 1)), -1).label).toBe('December 2025');
    expect(shiftPeriod(periodOf('quarter', at(2026, 11), 7), -1, 7).label).toBe('Q3 2026');
    expect(shiftPeriod(periodOf('year', at(2026, 11), 7), -1, 7).label).toBe('2025–26');
  });

  it('finds the same period a year earlier', () => {
    expect(yearEarlier(periodOf('month', at(2026, 11))).label).toBe('November 2025');
    expect(yearEarlier(periodOf('quarter', at(2026, 11), 7), 7).label).toBe('Q4 2025');
  });

  it('lists the trailing periods, oldest first, ending with the one given', () => {
    const months = trailing(periodOf('month', at(2026, 11)), 13);
    expect(months).toHaveLength(13);
    expect([months[0].label, months[12].label]).toEqual(['November 2025', 'November 2026']);
  });

  it('splits a period into smaller ones', () => {
    expect(subPeriods(periodOf('month', at(2026, 11)), 'day')).toHaveLength(30);
    expect(subPeriods(periodOf('month', at(2028, 2)), 'day')).toHaveLength(29);
    expect(subPeriods(periodOf('quarter', at(2026, 11), 7), 'month', 7).map((p) => p.shortLabel)).toEqual(['Oct ’26', 'Nov ’26', 'Dec ’26']);
    expect(subPeriods(periodOf('year', at(2026, 11), 7), 'quarter', 7).map((p) => p.label)).toEqual(['Q3 2026', 'Q4 2026', 'Q1 2027', 'Q2 2027']);
  });

  it('lists every period the data touches, newest first', () => {
    const list = periodsBetween('month', at(2025, 10, 9), at(2026, 12, 1));
    expect(list).toHaveLength(15);
    expect([list[0].label, list[14].label]).toEqual(['December 2026', 'October 2025']);
  });
});
