import type { Cell } from './parse';
import type { TemplateField } from '../templates/schema';

/**
 * A stored value. Dates are stored as milliseconds since 1970 of the clock time
 * as written in the file, read as if it were UTC. Nothing is ever shifted between
 * time zones: "15:48" in the export is 15:48 in the report.
 */
export type Value = string | number | boolean | null | string[];

export interface Coerced {
  value: Value;
  /** False when the cell had something in it that could not be read as the field's type. */
  ok: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const TIME = String.raw`(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([AaPp])?\.?[Mm]?\.?`;
const ISO = new RegExp(String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]${TIME})?\s*(?:Z|[+-]\d{2}:?\d{2})?$`);
const DAY_MONTH_NAME = new RegExp(String.raw`^(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4})(?:,?\s+(?:at\s+)?${TIME})?$`);
const MONTH_NAME_DAY = new RegExp(String.raw`^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})(?:,?\s+(?:at\s+)?${TIME})?$`);
const NUMERIC = new RegExp(String.raw`^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:,?\s+${TIME})?$`);

function build(year: number, month: number, day: number, time: (string | undefined)[]): number | null {
  let hour = time[0] === undefined ? 0 : Number(time[0]);
  const minute = time[1] === undefined ? 0 : Number(time[1]);
  const second = time[2] === undefined ? 0 : Number(time[2]);
  const meridiem = time[3]?.toLowerCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'p' && hour < 12) hour += 12;
    if (meridiem === 'a' && hour === 12) hour = 0;
  }
  if (month < 0 || month > 11 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const ms = Date.UTC(year, month, day, hour, minute, second);
  const check = new Date(ms);
  // Rejects dates that do not exist, such as 31 February.
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) return null;
  return ms;
}

/** Reads a date written as text. Returns null when the text is not a date this app recognises. */
export function parseDateText(text: string): number | null {
  const s = text.trim().replace(/\s+/g, ' ');
  if (!s) return null;

  let m = ISO.exec(s);
  if (m) return build(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m.slice(4, 8));

  m = DAY_MONTH_NAME.exec(s);
  if (m) {
    const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
    return month === undefined ? null : build(Number(m[3]), month, Number(m[1]), m.slice(4, 8));
  }

  m = MONTH_NAME_DAY.exec(s);
  if (m) {
    const month = MONTHS[m[1].slice(0, 3).toLowerCase()];
    return month === undefined ? null : build(Number(m[3]), month, Number(m[2]), m.slice(4, 8));
  }

  m = NUMERIC.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let year = Number(m[3]);
    if (m[3].length === 2) year += year < 70 ? 2000 : 1900;
    // Month first, as written in the US, unless the first number cannot be a month.
    const [month, day] = a > 12 ? [b, a] : [a, b];
    return build(year, month - 1, day, m.slice(4, 8));
  }

  return null;
}

/** Excel stores a date as days since 30 December 1899. */
function fromExcelSerial(serial: number): number | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  return Math.round((serial - 25569) * 86400) * 1000;
}

const DAY_MS = 86_400_000;

function toDate(cell: Exclude<Cell, null>, dateOnly: boolean): number | null {
  let ms: number | null;
  if (cell instanceof Date) ms = Number.isNaN(cell.getTime()) ? null : cell.getTime();
  else if (typeof cell === 'number') ms = fromExcelSerial(cell);
  else if (typeof cell === 'string') ms = parseDateText(cell);
  else ms = null;
  if (ms === null) return null;
  return dateOnly ? Math.floor(ms / DAY_MS) * DAY_MS : ms;
}

function toNumber(cell: Exclude<Cell, null>): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== 'string') return null;
  let s = cell.trim();
  const negative = /^\(.*\)$/.test(s);
  if (negative) s = s.slice(1, -1);
  s = s.replace(/[$€£,\s]/g, '').replace(/%$/, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toText(cell: Exclude<Cell, null>): string {
  if (cell instanceof Date) {
    const d = cell;
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }
  return String(cell).trim();
}

/** Converts one cell to the type a template field asks for. Empty cells are always fine. */
export function coerceCell(type: TemplateField['type'], cell: Cell): Coerced {
  if (cell === null || (typeof cell === 'string' && cell.trim() === '')) {
    return { value: type === 'list' ? [] : null, ok: true };
  }
  // Many exports write a lone dash where a number would be zero or missing. It is read as empty, not as a mistake.
  if (type === 'number' && typeof cell === 'string' && /^[-–—]$/.test(cell.trim())) return { value: null, ok: true };
  switch (type) {
    case 'text':
      return { value: toText(cell), ok: true };
    case 'number': {
      const n = toNumber(cell);
      return { value: n, ok: n !== null };
    }
    case 'date':
    case 'datetime': {
      const ms = toDate(cell, type === 'date');
      return { value: ms, ok: ms !== null };
    }
    case 'list': {
      const items = toText(cell)
        .split(/[,;|]/)
        .map((item) => item.trim())
        .filter(Boolean);
      return { value: items, ok: true };
    }
  }
}

export function sameValue(a: Value, b: Value): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => item === b[i]);
  }
  return a === b;
}
