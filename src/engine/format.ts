import type { Metric } from '../templates/schema';

const MINUS = '−';
export const NO_VALUE = '–';

function fixed(value: number, decimals: number, trim = false): string {
  const text = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: trim ? 0 : decimals, maximumFractionDigits: decimals });
  // Avoid "−0.0" for values that round to zero.
  const isZero = Number(Math.abs(value).toFixed(decimals)) === 0;
  return value < 0 && !isZero ? `${MINUS}${text}` : text;
}

/** How a metric's value is written: "282", "74.5%", "22.7", "$1,200". */
export function formatValue(metric: Pick<Metric, 'format' | 'decimals'> & { trimZeros?: boolean }, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return NO_VALUE;
  switch (metric.format) {
    case 'percent':
      return `${fixed(value * 100, metric.decimals)}%`;
    case 'currency':
      return value < 0 ? `${MINUS}$${fixed(-value, metric.decimals)}` : `$${fixed(value, metric.decimals)}`;
    default:
      return fixed(value, metric.decimals, metric.trimZeros);
  }
}

export function formatCount(value: number): string {
  return fixed(value, 0);
}

export interface Change {
  /** "+20", "−3.3 h", "+4.2 pts", or "No change". */
  text: string;
  direction: 'up' | 'down' | 'same';
  /** Whether the change is good news, bad news, or neither, by what the metric says is better. */
  tone: 'good' | 'bad' | 'neutral';
}

/** The change from one period to the next, in the metric's own units. Null when either side is missing. */
export function formatChange(metric: Pick<Metric, 'format' | 'decimals' | 'better'>, now: number | null, before: number | null): Change | null {
  if (now === null || before === null) return null;
  // Compare what the reader sees: values that print the same have not changed.
  const scale = metric.format === 'percent' ? 100 : 1;
  const difference = Number((now * scale).toFixed(metric.decimals)) - Number((before * scale).toFixed(metric.decimals));
  const rounded = Number(difference.toFixed(metric.decimals));
  if (rounded === 0) return { text: 'No change', direction: 'same', tone: 'neutral' };

  const unit = metric.format === 'percent' ? ' pts' : metric.format === 'hours' ? ' h' : metric.format === 'days' ? ' d' : '';
  const amount =
    metric.format === 'currency' ? `$${fixed(Math.abs(rounded), metric.decimals)}` : fixed(Math.abs(rounded), metric.decimals);
  const direction = rounded > 0 ? 'up' : 'down';
  const tone = metric.better === 'neither' ? 'neutral' : metric.better === direction ? 'good' : 'bad';
  return { text: `${rounded > 0 ? '+' : MINUS}${amount}${unit}`, direction, tone };
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A moment from the data, as a date: "1 December 2026". */
export function formatDay(ms: number): string {
  return DATE.format(ms);
}
