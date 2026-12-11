import type { TabsRead } from '../data/combine';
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

/** What the data step says after joining a workbook's tabs: what was read, and what was left out and why. */
export function describeTabs(tabs: TabsRead): { read: string; leftOut: string[] } {
  const names = tabs.used.map((tab) => tab.name);
  const read =
    names.length === 1
      ? `Read 1 tab: ${names[0]}.`
      : `Read ${count(names.length)} tabs as one set of rows: ${listOf(names)}.`;
  const leftOut: string[] = [];
  const noRows = tabs.leftOut.filter((tab) => tab.why === 'noRows').map((tab) => tab.name);
  if (noRows.length > 0) leftOut.push(`${listOf(noRows)} ${noRows.length === 1 ? 'has' : 'have'} no rows yet.`);
  for (const tab of tabs.leftOut) {
    if (tab.why === 'noColumns') leftOut.push(`${tab.name} has no column for ${listOf(tab.missing)}.`);
  }
  return { read, leftOut };
}
