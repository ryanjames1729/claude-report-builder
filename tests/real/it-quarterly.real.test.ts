import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { parseXlsx, type ParsedSheet } from '../../src/data/parse';
import { createEngine, type Engine } from '../../src/engine/evaluate';
import { shiftPeriod, subPeriods, trailing } from '../../src/engine/periods';
import { validateTemplate, type KeywordRule } from '../../src/templates/schema';

/**
 * The quarterly review from the real workbook, checked against the Q4 2026 review that was
 * made by hand. Needs REPORT_BUILDER_REAL_DATA; skipped otherwise.
 *
 * The topic rules are read from the workbook's Settings tab. The team rules are built from the
 * data and from a local file at test time; they are test settings, not part of the template.
 */
const dir = process.env.REPORT_BUILDER_REAL_DATA;
const files = dir && existsSync(dir) ? readdirSync(dir) : [];
const workbook = files.find((f) => f.endsWith('.xlsx') && /ticket/i.test(f));
// Names of real people never go in the repo. The one this test needs is read from a file that is not committed:
// .local/real-settings.json, as { "formerAgent": "..." }. Without it the test is skipped.
const localSettings = new URL('../../.local/real-settings.json', import.meta.url);
const formerAgent: string | undefined = existsSync(localSettings) ? JSON.parse(readFileSync(localSettings, 'utf8')).formerAgent : undefined;
const xlsx = formerAgent ? workbook : undefined;

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../../templates/it-tickets.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

function rulesFrom(settings: ParsedSheet): KeywordRule[] {
  const all = [settings.columns, ...settings.rows.map((row) => row.map((cell) => (cell === null ? '' : String(cell))))];
  const header = all.findIndex((row) => row[0] === 'Topic' && String(row[1]).startsWith('Keywords'));
  return all.slice(header + 1).filter((row) => row[0] && row[1]).map((row) => ({ label: row[0], keywords: row[1].split(',') }));
}

describe.skipIf(!xlsx)('IT Tickets, quarterly and annual, from the real workbook', async () => {
  const staff = 'In-house staff';
  let quarterly: Engine;
  let annual: Engine;
  const round = (value: number | null, digits = 1, scale = 1) => (value === null ? null : Number((value * scale).toFixed(digits)));

  if (xlsx) {
    const sheets = await parseXlsx(new Blob([readFileSync(join(dir!, xlsx))]));
    const tickets = sheets.find((s) => s.name === 'Tickets')!;
    const data = applyMapping(template.fields, autoMatch(template.fields, tickets.columns), tickets);
    const [partner, nobody] = [tickets.rows[0][tickets.columns.indexOf('Assigned Agent')], 'unassigned'];
    const settings = {
      topicRules: rulesFrom(sheets.find((s) => s.name === 'Settings')!),
      // The service desk by name, with the agent who worked its queue until early 2026; unassigned
      // tickets in neither team; everyone else is staff.
      teamRules: [
        { label: String(partner), keywords: [String(partner), formerAgent!] },
        { label: 'Others', keywords: [nobody] },
      ],
      partnerTeam: String(partner),
      staffTeam: staff,
    };
    quarterly = createEngine({ template, viewKey: 'quarterly', data, settings });
    annual = createEngine({ template, viewKey: 'annual', data, settings });
  }

  it('opens on Q4 2026, covering October and November', () => {
    const q4 = quarterly.period();
    expect(q4.label).toBe('Q4 2026');
    expect(quarterly.coverage(q4)).toMatchObject({ label: 'October and November', months: 2, complete: false });
    // Data begins on 9 October 2025, so that October is left out and Q4 2025 is November and December.
    const first = shiftPeriod(q4, -4, quarterly.yearStart);
    expect(quarterly.coverage(first)).toMatchObject({ label: 'November and December', months: 2 });
    expect(quarterly.covers(shiftPeriod(q4, -5, quarterly.yearStart))).toBe(false);
  });

  it('gives the six headline figures of the review', () => {
    const q4 = quarterly.period();
    const q3 = shiftPeriod(q4, -1, quarterly.yearStart);
    expect(quarterly.value('opened', q4).value).toBe(544);
    expect(quarterly.value('openedPerMonth', q4).value).toBe(272);
    expect(round(quarterly.value('openedPerMonth', q3).value, 0)).toBe(311); // "−39 vs Q3"
    expect(quarterly.value('openAtEnd', q4).value).toBe(44);
    expect(quarterly.value('openAtEnd', q3).value).toBe(133); // "−89 vs end of Q3"
    expect(quarterly.value('firstReplyOnTarget', q4)).toMatchObject({ hits: 206, rows: 285 });
    expect(quarterly.value('resolvedOnTarget', q4)).toMatchObject({ hits: 318, rows: 633 });
    expect(round(quarterly.value('medianHoursToResolve', q4).value)).toBe(23.9);
    expect(round(quarterly.value('medianHoursToResolve', q3).value)).toBe(41.8); // "−17.9 h vs Q3"
    expect(quarterly.value('closedByPartner', q4)).toMatchObject({ hits: 452, rows: 633 });
    expect(round(quarterly.value('closedByPartner', q4).value, 1, 100)).toBe(71.4);
  });

  it('fills the scorecard for all five quarters', () => {
    const quarters = trailing(quarterly.period(), 5, quarterly.yearStart);
    const column = (key: string, digits = 1, scale = 1) => quarters.map((q) => round(quarterly.value(key, q).value, digits, scale));
    expect(quarters.map((q) => q.shortLabel)).toEqual(['Q4 ’25', 'Q1 ’26', 'Q2 ’26', 'Q3 ’26', 'Q4 ’26']);
    expect(column('openAtEnd', 0)).toEqual([97, 79, 107, 133, 44]);
    expect(column('firstReplyOnTarget', 1, 100)).toEqual([58.8, 61.2, 71.9, 64.7, 72.3]);
    expect(column('medianFirstReplyHours')).toEqual([1.9, 1.4, 0.7, 0.8, 0.4]);
    expect(column('resolvedOnTarget', 1, 100)).toEqual([33.2, 42.4, 55.3, 46.3, 50.2]);
    expect(column('medianHoursToResolve')).toEqual([94.9, 47.9, 19.9, 41.8, 23.9]);
    expect(column('slowestTenthDays')).toEqual([19.9, 44.9, 20.9, 34.2, 29.1]);
    expect(column('noReplyShare', 1, 100)).toEqual([50.8, 52.0, 46.2, 31.4, 31.5]);
  });

  it('gives the volume chart its bars', () => {
    const quarters = trailing(quarterly.period(), 4, quarterly.yearStart);
    expect(quarterly.series('opened', quarters).map((r) => r.value)).toEqual([668, 612, 934, 544]);
    expect(quarterly.series('resolved', quarters).map((r) => r.value)).toEqual([686, 584, 908, 633]);
  });

  it('sets the two teams side by side, by who each ticket is assigned to', () => {
    const quarters = trailing(quarterly.period(), 5, quarterly.yearStart);
    const partner = String(quarterly.settings.partnerTeam);
    const row = (team: string, at: number) => {
      const where = { field: 'assignedTeam', op: 'eq' as const, value: team };
      const q = quarters[at];
      return [
        quarterly.value('opened', q, where).value,
        quarterly.value('openAtEnd', q, where).value,
        round(quarterly.value('firstReplyOnTarget', q, where).value, 1, 100),
        round(quarterly.value('resolvedOnTarget', q, where).value, 1, 100),
        round(quarterly.value('medianHoursToResolve', q, where).value),
      ];
    };
    expect(row(partner, 4)).toEqual([422, 25, 65.1, 55.0, 19.7]);
    expect(row(staff, 4)).toEqual([122, 19, 82.8, 35.1, 146.0]);
    expect(row(partner, 3)).toEqual([695, 85, 62.1, 49.9, 24.3]);
    expect(row(staff, 3)).toEqual([239, 48, 68.7, 35.1, 81.6]);
    expect(row(partner, 2)).toEqual([461, 76, 77.6, 61.8, 6.2]);
    expect(row(staff, 2)).toEqual([146, 31, 65.6, 36.6, 67.8]);
    // The review printed this median as 26.2. It is a tie at 26.25, which rounds up here.
    expect(row(partner, 1)).toEqual([471, 49, 61.0, 46.8, 26.3]);
    expect(quarterly.value('medianHoursToResolve', quarters[1], { field: 'assignedTeam', op: 'eq', value: partner }).value).toBeCloseTo(26.25, 6);
    expect(row(staff, 1)).toEqual([197, 30, 61.3, 31.3, 96.2]);
    expect(row(partner, 0)).toEqual([209, 69, 57.6, 26.1, 144.8]);
    expect(row(staff, 0)).toEqual([76, 28, 54.5, 31.5, 28.8]);
  });

  it('fills the topic heat table', () => {
    const q4 = quarterly.period();
    const quarters = trailing(q4, 5, quarterly.yearStart);
    const topic = (name: string) => {
      const where = { field: 'topic', op: 'eq' as const, value: name };
      return {
        byQuarter: quarters.map((q) => quarterly.value('opened', q, where).value),
        perMonth: [round(quarterly.value('openedPerMonth', quarters[3], where).value), round(quarterly.value('openedPerMonth', q4, where).value)],
        onTarget: round(quarterly.value('resolvedOnTarget', q4, where).value, 0, 100),
        median: round(quarterly.value('medianHoursToResolve', q4, where).value),
      };
    };
    expect(topic('Printing & copiers')).toEqual({ byQuarter: [35, 42, 71, 153, 46], perMonth: [51.0, 23.0], onTarget: 63, median: 2.5 });
    expect(topic('Phishing & security reports')).toEqual({ byQuarter: [2, 2, 12, 20, 83], perMonth: [6.7, 41.5], onTarget: 89, median: 0.4 });
    expect(topic('Chromebooks')).toEqual({ byQuarter: [12, 33, 35, 15, 17], perMonth: [5.0, 8.5], onTarget: 5, median: 194.8 });
    expect(topic('Accounts & passwords').byQuarter).toEqual([40, 101, 43, 133, 46]);
  });

  it('gives a year that adds up to its months and says it is not complete', () => {
    const year = annual.period();
    expect(year.label).toBe('2026–27');
    expect(annual.coverage(year)).toMatchObject({ label: 'July to November', months: 5, complete: false });
    expect(annual.value('opened', year).value).toBe(934 + 544);
    const months = subPeriods(year, 'month', annual.yearStart).filter((m) => annual.covers(m));
    expect(months).toHaveLength(5);
    const before = shiftPeriod(year, -1, annual.yearStart);
    expect(annual.coverage(before)).toMatchObject({ label: 'November to June', months: 8 });
    expect(annual.value('opened', before).value).toBe(341 + 668 + 612);
  });
});
