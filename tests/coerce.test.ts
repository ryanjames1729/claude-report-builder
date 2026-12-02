import { describe, expect, it } from 'vitest';
import { coerceCell, parseDateText, sameValue } from '../src/data/coerce';

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => Date.UTC(y, m - 1, d, h, min, s);

describe('parseDateText', () => {
  it.each([
    ['19 Nov 2026 15:48', at(2026, 11, 19, 15, 48)],
    ['01 Dec 2026 09:40', at(2026, 12, 1, 9, 40)],
    ['1 December 2026', at(2026, 12, 1)],
    ['19-Nov-2026', at(2026, 11, 19)],
    ['2026-11-19', at(2026, 11, 19)],
    ['2026-11-19 15:48:07', at(2026, 11, 19, 15, 48, 7)],
    ['2026-11-19T15:48:07.250Z', at(2026, 11, 19, 15, 48, 7)],
    ['2026-11-19T15:48:00-05:00', at(2026, 11, 19, 15, 48)],
    ['Nov 19, 2026', at(2026, 11, 19)],
    ['November 19, 2026 3:48 PM', at(2026, 11, 19, 15, 48)],
    ['Sept 3, 2026 at 12:05 am', at(2026, 9, 3, 0, 5)],
    ['11/19/2026', at(2026, 11, 19)],
    ['3/4/2026 12:30 PM', at(2026, 3, 4, 12, 30)],
    ['19/11/2026', at(2026, 11, 19)],
    ['3/4/26', at(2026, 3, 4)],
    ['  2026-01-05   08:00 ', at(2026, 1, 5, 8)],
  ])('reads %s', (text, expected) => {
    expect(parseDateText(text)).toBe(expected);
  });

  it.each(['', 'yesterday', '31 Feb 2026', '2026-13-01', '25:00', '13/13/2026', '19 Nov 2026 13:00 PM', '#IT00013023'])(
    'refuses %j',
    (text) => {
      expect(parseDateText(text)).toBeNull();
    },
  );
});

describe('coerceCell', () => {
  it('treats empty cells as fine for every type', () => {
    expect(coerceCell('number', null)).toEqual({ value: null, ok: true });
    expect(coerceCell('datetime', '   ')).toEqual({ value: null, ok: true });
    expect(coerceCell('list', null)).toEqual({ value: [], ok: true });
  });

  it('reads numbers written the ways spreadsheets write them', () => {
    expect(coerceCell('number', '16912.0').value).toBe(16912);
    expect(coerceCell('number', ' 1,234.50 ').value).toBe(1234.5);
    expect(coerceCell('number', '$2,400').value).toBe(2400);
    expect(coerceCell('number', '(350.25)').value).toBe(-350.25);
    expect(coerceCell('number', '74.5%').value).toBe(74.5);
    expect(coerceCell('number', 47).value).toBe(47);
    expect(coerceCell('number', 'n/a')).toEqual({ value: null, ok: false });
    expect(coerceCell('number', '12 apples')).toEqual({ value: null, ok: false });
  });

  it('keeps the clock time of a workbook date and drops the time for a date field', () => {
    const cell = new Date(at(2026, 12, 1, 9, 25));
    expect(coerceCell('datetime', cell).value).toBe(at(2026, 12, 1, 9, 25));
    expect(coerceCell('date', cell).value).toBe(at(2026, 12, 1));
    expect(coerceCell('date', '19 Nov 2026 15:48').value).toBe(at(2026, 11, 19));
  });

  it('reads an Excel day number as a date', () => {
    expect(coerceCell('date', 46357).value).toBe(at(2026, 12, 1));
    expect(coerceCell('datetime', 46357.5).value).toBe(at(2026, 12, 1, 12));
  });

  it('flags text that is not a date', () => {
    expect(coerceCell('datetime', 'soon')).toEqual({ value: null, ok: false });
  });

  it('splits lists and trims text', () => {
    expect(coerceCell('list', 'print, identity;  av ').value).toEqual(['print', 'identity', 'av']);
    expect(coerceCell('text', '  Closed ').value).toBe('Closed');
    expect(coerceCell('text', 13023).value).toBe('13023');
  });
});

describe('sameValue', () => {
  it('compares lists by content', () => {
    expect(sameValue(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameValue(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameValue([], null)).toBe(false);
    expect(sameValue(3, 3)).toBe(true);
    expect(sameValue('3', 3)).toBe(false);
  });
});
