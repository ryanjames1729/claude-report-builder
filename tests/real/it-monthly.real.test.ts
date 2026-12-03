import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { mergeRows } from '../../src/data/merge';
import { parseCsvText, parseXlsx, type ParsedSheet } from '../../src/data/parse';
import { createEngine, type Engine } from '../../src/engine/evaluate';
import { periodOf, shiftPeriod, subPeriods, trailing, yearEarlier } from '../../src/engine/periods';
import { validateTemplate, type KeywordRule } from '../../src/templates/schema';

/**
 * Acceptance check 1: the engine reproduces the November 2026 report from the real data.
 *
 * Real exports never live in the repo. Point REPORT_BUILDER_REAL_DATA at a folder holding
 * the Ticket Insights workbook and the help desk CSV. Skipped otherwise.
 *
 * The topic rules come from the workbook's own Settings tab at test time, so the rules
 * that produced the original report are used without being copied into this repo.
 */
const dir = process.env.REPORT_BUILDER_REAL_DATA;
const files = dir && existsSync(dir) ? readdirSync(dir) : [];
const xlsx = files.find((f) => f.endsWith('.xlsx') && /ticket/i.test(f));
const csv = files.find((f) => f.endsWith('.csv'));

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../../templates/it-tickets.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

function rulesFrom(settings: ParsedSheet): KeywordRule[] {
  const all = [settings.columns, ...settings.rows.map((row) => row.map((cell) => (cell === null ? '' : String(cell))))];
  const header = all.findIndex((row) => row[0] === 'Topic' && String(row[1]).startsWith('Keywords'));
  return all
    .slice(header + 1)
    .filter((row) => row[0] && row[1])
    .map((row) => ({ label: row[0], keywords: row[1].split(',') }));
}

describe.skipIf(!xlsx)('IT Tickets, November 2026, from the real workbook', async () => {
  let engine: Engine;
  let sheets: ParsedSheet[];
  const nov = periodOf('month', Date.UTC(2026, 10, 15));
  const oct = shiftPeriod(nov, -1);
  const nov25 = yearEarlier(nov);
  const pct = (key: string, period = nov) => Math.round((engine.value(key, period).value ?? NaN) * 1000) / 10;
  const one = (key: string, period = nov) => Math.round((engine.value(key, period).value ?? NaN) * 10) / 10;

  if (xlsx) {
    sheets = await parseXlsx(new Blob([readFileSync(join(dir!, xlsx))]));
    const tickets = sheets.find((s) => s.name === 'Tickets')!;
    const data = applyMapping(template.fields, autoMatch(template.fields, tickets.columns), tickets);
    const topicRules = rulesFrom(sheets.find((s) => s.name === 'Settings')!);
    engine = createEngine({ template, viewKey: 'monthly', data, settings: { topicRules } });
  }

  it('reads through 1 December 2026', () => {
    expect(engine.rows).toHaveLength(3262);
    expect(new Date(engine.asOf).toISOString()).toBe('2026-12-01T09:40:00.000Z');
    expect(engine.isPartial(nov)).toBe(false);
  });

  it('gives the six headline figures', () => {
    expect(engine.value('opened', nov).value).toBe(282);
    expect(engine.value('resolved', nov).value).toBe(292);
    expect(engine.value('openAtEnd', nov).value).toBe(44);
    expect(engine.value('firstReplyOnTarget', nov)).toMatchObject({ hits: 102, rows: 137 });
    expect(pct('firstReplyOnTarget')).toBe(74.5);
    expect(engine.value('resolvedOnTarget', nov)).toMatchObject({ hits: 153, rows: 292 });
    expect(pct('resolvedOnTarget')).toBe(52.4);
    expect(one('medianHoursToResolve')).toBe(22.7);
  });

  it('gives the changes against October and the year before', () => {
    expect(engine.value('opened', oct).value).toBe(262); // "+20 vs October"
    expect(engine.value('opened', nov25).value).toBe(141);
    expect(engine.value('resolved', oct).value).toBe(341); // "−49 vs October"
    expect(engine.value('openAtEnd', oct).value).toBe(54); // "−10 vs end of October"
    expect(Math.round((pct('firstReplyOnTarget') - pct('firstReplyOnTarget', oct)) * 10) / 10).toBe(4.2);
    expect(Math.round((pct('resolvedOnTarget') - pct('resolvedOnTarget', oct)) * 10) / 10).toBe(4.0);
    expect(Math.round((one('medianHoursToResolve') - one('medianHoursToResolve', oct)) * 10) / 10).toBe(-3.3);
  });

  it('sorts November into the same topics, in the same order', () => {
    const groups = engine.breakdown('opened', nov, 'topic');
    expect(Object.fromEntries(groups.map((g) => [g.name, g.result.value]))).toEqual({
      Other: 52, 'Phishing & security reports': 43, 'Classroom AV & events': 29, 'Printing & copiers': 27,
      'Laptops & computers': 26, 'Accounts & passwords': 26, 'Not an IT request': 19, 'Automated alerts': 14,
      'Network & Wi-Fi': 8, Chromebooks: 8, 'Academic apps': 7, 'Admin & business apps': 7, 'Phones & PA': 6,
      'Badges, doors & cameras': 5, iPads: 5,
    });
    expect(groups.slice(0, 4).map((g) => g.name)).toEqual(['Other', 'Phishing & security reports', 'Classroom AV & events', 'Printing & copiers']);
  });

  it('fills the topic table: both comparison months and how each topic was handled', () => {
    const topics = engine.breakdown('opened', nov, 'topic').map((g) => g.name);
    const column = (key: string, period = nov) =>
      Object.fromEntries(engine.breakdown(key, period, 'topic', { groups: topics }).map((g) => [g.name, g.result.value]));
    const rounded = (values: Record<string, number | null>, digits: number, scale = 1) =>
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === null ? null : Number((v * scale).toFixed(digits))]));
    const pick = (values: Record<string, number | null>, names: string[]) => names.map((n) => values[n]);
    const shown = ['Other', 'Phishing & security reports', 'Printing & copiers', 'Chromebooks', 'Admin & business apps', 'Network & Wi-Fi'];

    expect(pick(column('opened', oct), shown)).toEqual([48, 40, 19, 9, 14, 3]);
    expect(pick(column('opened', nov25), shown)).toEqual([31, 1, 11, 8, 7, 3]);
    expect(pick(column('closedSoFar'), shown)).toEqual([48, 43, 24, 6, 7, 7]);
    expect(pick(rounded(column('closedOnTarget'), 0, 100), shown)).toEqual([48, 81, 67, 0, 0, 86]);
    expect(pick(rounded(column('medianHoursToClose'), 1), shown)).toEqual([43.6, 0.7, 1.3, 177.1, 168.0, 4.8]);
    expect(pick(column('stillOpen'), shown)).toEqual([4, 0, 3, 2, 0, 1]);
  });

  it('gives the figures the written patterns quote', () => {
    expect(engine.value('requestsOpened', nov).value).toBe(206); // "this November had 206 tickets"
    expect(engine.value('requestsOpened', nov25).value).toBe(122); // "against 122 a year ago"
    expect(engine.value('noReplyLogged', nov)).toMatchObject({ hits: 70, rows: 206 }); // "70 (34%) have no agent reply logged"
    expect(engine.value('resolvedAfterAWeek', nov)).toMatchObject({ hits: 84, rows: 292 }); // "84 of the 292 ... more than seven days"
  });

  it('gives the charts their series', () => {
    const months = trailing(nov, 13);
    const backlog = engine.series('openAtEnd', months).map((r) => r.value);
    expect(Math.max(...(backlog as number[]))).toBe(133); // "The September peak of 133"
    expect(months[backlog.indexOf(133)].label).toBe('September 2026');
    expect(backlog[12]).toBe(44);

    const days = subPeriods(nov, 'day');
    const perDay = engine.series('opened', days).map((r) => r.value as number);
    expect(Math.max(...perDay)).toBe(33); // "The busiest day brought 33 tickets (12 Nov ...)"
    expect(days[perDay.indexOf(33)].label).toBe('12 November 2026');
    expect(perDay.reduce((a, b) => a + b, 0)).toBe(282);
  });

  it('counts open tickets by age as of the end of the data', () => {
    // The report said 41 open, in bands of 12, 7, 10, 7 and 5. The workbook holds one more
    // ticket with the status "Closed (not in latest export)", which it leaves out of "open now"
    // but which has no resolved date. With "Closed" as the only closed status it counts as
    // open here, in the oldest band.
    expect(engine.value('openNow', nov).value).toBe(42);
    const bands = ['0 to 7 days', '8 to 14 days', '15 to 30 days', '31 to 60 days', 'Over 60 days'];
    expect(engine.breakdown('openNow', nov, 'ageBand', { groups: bands }).map((g) => g.result.value)).toEqual([12, 7, 10, 7, 6]);
  });

  it.skipIf(!csv)('gives the same headline figures when the export and the workbook are merged, as the app does', () => {
    const fromCsv = parseCsvText(readFileSync(join(dir!, csv!), 'utf8'));
    const tickets = sheets.find((s) => s.name === 'Tickets')!;
    const first = mergeRows(null, applyMapping(template.fields, autoMatch(template.fields, fromCsv.columns), fromCsv), 'ticketId');
    const merged = mergeRows(first, applyMapping(template.fields, autoMatch(template.fields, tickets.columns), tickets), 'ticketId');
    expect(merged.rows).toHaveLength(3262);
    const viaMerge = createEngine({ template, viewKey: 'monthly', data: merged, settings: engine.settings });
    for (const key of ['opened', 'resolved', 'openAtEnd', 'firstReplyOnTarget', 'resolvedOnTarget', 'medianHoursToResolve']) {
      expect(viaMerge.value(key, nov), key).toEqual(engine.value(key, nov));
    }
  });
});
