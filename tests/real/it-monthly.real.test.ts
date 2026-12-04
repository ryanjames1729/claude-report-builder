import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { mergeRows } from '../../src/data/merge';
import { parseCsvText, parseXlsx, type ParsedSheet } from '../../src/data/parse';
import { createEngine, type Engine } from '../../src/engine/evaluate';
import { periodOf, shiftPeriod, subPeriods, trailing, yearEarlier } from '../../src/engine/periods';
import { validateTemplate, type KeywordRule } from '../../src/templates/schema';
import { expectedFigures } from './expected';

// Expected figures from the real exports are kept out of the repository. See ./expected.ts.
const fig = expectedFigures('itMonthly');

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
    expect(engine.rows).toHaveLength(fig(0));
    expect(new Date(engine.asOf).toISOString()).toBe(fig(1));
    expect(engine.isPartial(nov)).toBe(false);
  });

  it('gives the six headline figures', () => {
    expect(engine.value('opened', nov).value).toBe(fig(2));
    expect(engine.value('resolved', nov).value).toBe(fig(3));
    expect(engine.value('openAtEnd', nov).value).toBe(fig(4));
    expect(engine.value('firstReplyOnTarget', nov)).toMatchObject(fig(5));
    expect(pct('firstReplyOnTarget')).toBe(fig(6));
    expect(engine.value('resolvedOnTarget', nov)).toMatchObject(fig(7));
    expect(pct('resolvedOnTarget')).toBe(fig(8));
    expect(one('medianHoursToResolve')).toBe(fig(9));
  });

  it('gives the changes against October and the year before', () => {
    expect(engine.value('opened', oct).value).toBe(fig(10));
    expect(engine.value('opened', nov25).value).toBe(fig(11));
    expect(engine.value('resolved', oct).value).toBe(fig(12));
    expect(engine.value('openAtEnd', oct).value).toBe(fig(13));
    expect(Math.round((pct('firstReplyOnTarget') - pct('firstReplyOnTarget', oct)) * 10) / 10).toBe(fig(14));
    expect(Math.round((pct('resolvedOnTarget') - pct('resolvedOnTarget', oct)) * 10) / 10).toBe(fig(15));
    expect(Math.round((one('medianHoursToResolve') - one('medianHoursToResolve', oct)) * 10) / 10).toBe(fig(16));
  });

  it('sorts November into the same topics, in the same order', () => {
    const groups = engine.breakdown('opened', nov, 'topic');
    expect(Object.fromEntries(groups.map((g) => [g.name, g.result.value]))).toEqual(fig(17));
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

    expect(pick(column('opened', oct), shown)).toEqual(fig(18));
    expect(pick(column('opened', nov25), shown)).toEqual(fig(19));
    expect(pick(column('closedSoFar'), shown)).toEqual(fig(20));
    expect(pick(rounded(column('closedOnTarget'), 0, 100), shown)).toEqual(fig(21));
    expect(pick(rounded(column('medianHoursToClose'), 1), shown)).toEqual(fig(22));
    expect(pick(column('stillOpen'), shown)).toEqual(fig(23));
  });

  it('gives the figures the written patterns quote', () => {
    expect(engine.value('requestsOpened', nov).value).toBe(fig(24));
    expect(engine.value('requestsOpened', nov25).value).toBe(fig(25));
    expect(engine.value('noReplyLogged', nov)).toMatchObject(fig(26));
    expect(engine.value('resolvedAfterAWeek', nov)).toMatchObject(fig(27));
  });

  it('gives the charts their series', () => {
    const months = trailing(nov, 13);
    const backlog = engine.series('openAtEnd', months).map((r) => r.value);
    expect(Math.max(...(backlog as number[]))).toBe(fig(28));
    expect(months[backlog.indexOf(Math.max(...(backlog as number[])))].label).toBe(fig(29));
    expect(backlog[12]).toBe(fig(30));

    const days = subPeriods(nov, 'day');
    const perDay = engine.series('opened', days).map((r) => r.value as number);
    expect(Math.max(...perDay)).toBe(fig(31));
    expect(days[perDay.indexOf(Math.max(...perDay))].label).toBe(fig(32));
    expect(perDay.reduce((a, b) => a + b, 0)).toBe(fig(33));
  });

  it('counts open tickets by age as of the end of the data', () => {
    // The workbook holds one more ticket than the report counted as open: a
    // ticket with the status "Closed (not in latest export)", which it leaves out of "open now"
    // but which has no resolved date. With "Closed" as the only closed status it counts as
    // open here, in the oldest band.
    expect(engine.value('openNow', nov).value).toBe(fig(34));
    const bands = ['0 to 7 days', '8 to 14 days', '15 to 30 days', '31 to 60 days', 'Over 60 days'];
    expect(engine.breakdown('openNow', nov, 'ageBand', { groups: bands }).map((g) => g.result.value)).toEqual(fig(35));
  });

  it.skipIf(!csv)('gives the same headline figures when the export and the workbook are merged, as the app does', () => {
    const fromCsv = parseCsvText(readFileSync(join(dir!, csv!), 'utf8'));
    const tickets = sheets.find((s) => s.name === 'Tickets')!;
    const first = mergeRows(null, applyMapping(template.fields, autoMatch(template.fields, fromCsv.columns), fromCsv), 'ticketId');
    const merged = mergeRows(first, applyMapping(template.fields, autoMatch(template.fields, tickets.columns), tickets), 'ticketId');
    expect(merged.rows).toHaveLength(fig(36));
    const viaMerge = createEngine({ template, viewKey: 'monthly', data: merged, settings: engine.settings });
    for (const key of ['opened', 'resolved', 'openAtEnd', 'firstReplyOnTarget', 'resolvedOnTarget', 'medianHoursToResolve']) {
      expect(viaMerge.value(key, nov), key).toEqual(engine.value(key, nov));
    }
  });
});
