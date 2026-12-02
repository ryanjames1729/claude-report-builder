import type { ViewKey } from '../templates/schema';

/**
 * Periods of time. All dates in the app are clock times as written in the file, held as if
 * they were UTC, so everything here works in UTC and never shifts between time zones.
 */
export type Grain = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface Period {
  grain: Grain;
  /** First instant of the period. */
  start: number;
  /** First instant after the period. */
  end: number;
  /** "November 2026", "Q4 2026", "2026–27". */
  label: string;
  /** The name without the year, for use in a sentence: "November", "Q4". A year keeps its label. */
  name: string;
  /** For chart axes: "Nov ’26", "Q4 ’26", "12". */
  shortLabel: string;
}

export const VIEW_GRAIN: Record<ViewKey, Grain> = { monthly: 'month', quarterly: 'quarter', annual: 'year' };

/** The school and fiscal year start in July unless a template says otherwise. */
export const DEFAULT_YEAR_START = 7;

const DAY = 86_400_000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const short = (month: number) => MONTHS[month].slice(0, 3);
const yy = (year: number) => `’${String(year % 100).padStart(2, '0')}`;
/** Months since year 0, so month arithmetic is plain addition. */
const monthIndex = (ms: number) => {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};
const fromIndex = (index: number) => Date.UTC(Math.floor(index / 12), ((index % 12) + 12) % 12, 1);
const mod = (n: number, m: number) => ((n % m) + m) % m;

type MonthGrain = Exclude<Grain, 'day' | 'week'>;
const WEEK = 7 * DAY;
/** Weeks start on Monday. 1 January 1970 was a Thursday. */
const weekStart = (at: number) => (Math.floor((Math.floor(at / DAY) + 3) / 7) * 7 - 3) * DAY;

function week(at: number): Period {
  const start = weekStart(at);
  const d = new Date(start);
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return {
    grain: 'week',
    start,
    end: start + WEEK,
    label: `Week of ${day} ${d.getUTCFullYear()}`,
    name: `the week of ${day}`,
    shortLabel: `${d.getUTCDate()} ${short(d.getUTCMonth())}`,
  };
}

function months(grain: MonthGrain): number {
  return grain === 'month' ? 1 : grain === 'quarter' ? 3 : 12;
}

function build(grain: MonthGrain, startIndex: number, yearStart: number): Period {
  const start = fromIndex(startIndex);
  const end = fromIndex(startIndex + months(grain));
  const year = Math.floor(startIndex / 12);
  const month = mod(startIndex, 12);

  if (grain === 'month') {
    return { grain, start, end, label: `${MONTHS[month]} ${year}`, name: MONTHS[month], shortLabel: `${short(month)} ${yy(year)}` };
  }
  if (grain === 'quarter') {
    // Quarters are three-month blocks counted from the year start. When those line up with
    // calendar quarters (a January, April, July or October start) they get the familiar name.
    if (month % 3 === 0) {
      const q = month / 3 + 1;
      return { grain, start, end, label: `Q${q} ${year}`, name: `Q${q}`, shortLabel: `Q${q} ${yy(year)}` };
    }
    const last = mod(month + 2, 12);
    const lastYear = Math.floor((startIndex + 2) / 12);
    const label = `${short(month)}${lastYear !== year ? ` ${year}` : ''} to ${short(last)} ${lastYear}`;
    return { grain, start, end, label, name: `${short(month)} to ${short(last)}`, shortLabel: `${short(month)}–${short(last)} ${yy(lastYear)}` };
  }
  if (yearStart === 1) return { grain, start, end, label: String(year), name: String(year), shortLabel: String(year) };
  const span = `${year}–${String((year + 1) % 100).padStart(2, '0')}`;
  return { grain, start, end, label: span, name: span, shortLabel: span };
}

/** First instant of the month containing a moment. */
export function monthStart(at: number): number {
  return fromIndex(monthIndex(at));
}

/** First instant of the month after the one containing a moment. */
export function nextMonthStart(at: number): number {
  return fromIndex(monthIndex(at) + 1);
}

/** How many months lie between two month starts. */
export function monthsBetween(start: number, end: number): number {
  return Math.max(0, monthIndex(end) - monthIndex(start));
}

/** Names a run of months: "November", "October and November", "July to November". */
export function monthRange(start: number, end: number): { long: string; short: string } {
  const first = monthIndex(start);
  const last = monthIndex(end - 1);
  const name = (index: number) => MONTHS[mod(index, 12)];
  if (last <= first) return { long: name(first), short: short(mod(first, 12)) };
  const joiner = last === first + 1 ? ' and ' : ' to ';
  return { long: `${name(first)}${joiner}${name(last)}`, short: `${short(mod(first, 12))}–${short(mod(last, 12))}` };
}

/** The period of the given size that contains a moment. */
export function periodOf(grain: Grain, at: number, yearStart = DEFAULT_YEAR_START): Period {
  if (grain === 'day') {
    const start = Math.floor(at / DAY) * DAY;
    const d = new Date(start);
    return {
      grain,
      start,
      end: start + DAY,
      label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
      name: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`,
      shortLabel: String(d.getUTCDate()),
    };
  }
  if (grain === 'week') return week(at);
  const index = monthIndex(at);
  const offset = mod(index - (yearStart - 1), months(grain));
  return build(grain, index - offset, yearStart);
}

/** The period `count` steps later (or earlier, for a negative count). */
export function shiftPeriod(period: Period, count: number, yearStart = DEFAULT_YEAR_START): Period {
  if (period.grain === 'day') return periodOf('day', period.start + count * DAY, yearStart);
  if (period.grain === 'week') return week(period.start + count * WEEK);
  return build(period.grain, monthIndex(period.start) + count * months(period.grain), yearStart);
}

/** The same period one year earlier: November 2025 for November 2026. */
export function yearEarlier(period: Period, yearStart = DEFAULT_YEAR_START): Period {
  if (period.grain === 'day') {
    const d = new Date(period.start);
    return periodOf('day', Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()), yearStart);
  }
  if (period.grain === 'week') return week(period.start - 52 * WEEK);
  return build(period.grain, monthIndex(period.start) - 12, yearStart);
}

/** The last `count` periods ending with this one, oldest first. */
export function trailing(period: Period, count: number, yearStart = DEFAULT_YEAR_START): Period[] {
  return Array.from({ length: count }, (_, i) => shiftPeriod(period, i - (count - 1), yearStart));
}

/** The smaller periods that make up a period: the days of a month, the quarters of a year. */
export function subPeriods(period: Period, grain: Grain, yearStart = DEFAULT_YEAR_START): Period[] {
  const parts: Period[] = [];
  for (let part = periodOf(grain, period.start, yearStart); part.start < period.end; part = shiftPeriod(part, 1, yearStart)) {
    parts.push(part);
  }
  return parts;
}

/** Every period of a size that has any data, newest first, for the period picker. */
export function periodsBetween(grain: Grain, earliest: number, latest: number, yearStart = DEFAULT_YEAR_START): Period[] {
  const list: Period[] = [];
  const first = periodOf(grain, earliest, yearStart);
  for (let p = periodOf(grain, latest, yearStart); p.start >= first.start; p = shiftPeriod(p, -1, yearStart)) {
    list.push(p);
  }
  return list;
}
