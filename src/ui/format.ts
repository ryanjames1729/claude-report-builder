import type { Cell } from '../data/parse';

const whole = new Intl.NumberFormat('en-US');

export function count(n: number): string {
  return whole.format(n);
}

export function plural(n: number, one: string, many: string): string {
  return `${whole.format(n)} ${n === 1 ? one : many}`;
}

export function size(bytes: number): string {
  if (bytes < 1024) return 'under 1 KB';
  if (bytes < 1024 * 1024) return `${whole.format(Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** File times are stored as the clock time written in the file, so they are shown in UTC unshifted. */
const fileDateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
});

/** Times the app recorded itself (saved, last used) are shown in the viewer's own time zone. */
const localDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function day(ms: number): string {
  return localDay.format(ms);
}

export function showCell(cell: Cell): string {
  if (cell === null) return '';
  if (cell instanceof Date) return fileDateTime.format(cell);
  if (typeof cell === 'string') return cell.replace(/\s+/g, ' ');
  return String(cell);
}

/** A list in words: "A", "A and B", "A, B and C". */
export function listOf(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
