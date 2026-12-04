import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { parseXlsx, type ParsedSheet } from '../../src/data/parse';
import { createEngine, type Engine } from '../../src/engine/evaluate';
import { shiftPeriod, subPeriods, trailing } from '../../src/engine/periods';
import { validateTemplate, type KeywordRule } from '../../src/templates/schema';
import { expectedFigures } from './expected';

// Expected figures from the real exports are kept out of the repository. See ./expected.ts.
const fig = expectedFigures('itQuarterly');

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
    expect(q4.label).toBe(fig(0));
    expect(quarterly.coverage(q4)).toMatchObject(fig(1));
    // Data begins on 9 October 2025, so that October is left out and Q4 2025 is November and December.
    const first = shiftPeriod(q4, -4, quarterly.yearStart);
    expect(quarterly.coverage(first)).toMatchObject(fig(2));
    expect(quarterly.covers(shiftPeriod(q4, -5, quarterly.yearStart))).toBe(false);
  });

  it('gives the six headline figures of the review', () => {
    const q4 = quarterly.period();
    const q3 = shiftPeriod(q4, -1, quarterly.yearStart);
    expect(quarterly.value('opened', q4).value).toBe(fig(3));
    expect(quarterly.value('openedPerMonth', q4).value).toBe(fig(4));
    expect(round(quarterly.value('openedPerMonth', q3).value, 0)).toBe(fig(5));
    expect(quarterly.value('openAtEnd', q4).value).toBe(fig(6));
    expect(quarterly.value('openAtEnd', q3).value).toBe(fig(7));
    expect(quarterly.value('firstReplyOnTarget', q4)).toMatchObject(fig(8));
    expect(quarterly.value('resolvedOnTarget', q4)).toMatchObject(fig(9));
    expect(round(quarterly.value('medianHoursToResolve', q4).value)).toBe(fig(10));
    expect(round(quarterly.value('medianHoursToResolve', q3).value)).toBe(fig(11));
    expect(quarterly.value('closedByPartner', q4)).toMatchObject(fig(12));
    expect(round(quarterly.value('closedByPartner', q4).value, 1, 100)).toBe(fig(13));
  });

  it('fills the scorecard for all five quarters', () => {
    const quarters = trailing(quarterly.period(), 5, quarterly.yearStart);
    const column = (key: string, digits = 1, scale = 1) => quarters.map((q) => round(quarterly.value(key, q).value, digits, scale));
    expect(quarters.map((q) => q.shortLabel)).toEqual(fig(14));
    expect(column('openAtEnd', 0)).toEqual(fig(15));
    expect(column('firstReplyOnTarget', 1, 100)).toEqual(fig(16));
    expect(column('medianFirstReplyHours')).toEqual(fig(17));
    expect(column('resolvedOnTarget', 1, 100)).toEqual(fig(18));
    expect(column('medianHoursToResolve')).toEqual(fig(19));
    expect(column('slowestTenthDays')).toEqual(fig(20));
    expect(column('noReplyShare', 1, 100)).toEqual(fig(21));
  });

  it('gives the volume chart its bars', () => {
    const quarters = trailing(quarterly.period(), 4, quarterly.yearStart);
    expect(quarterly.series('opened', quarters).map((r) => r.value)).toEqual(fig(22));
    expect(quarterly.series('resolved', quarters).map((r) => r.value)).toEqual(fig(23));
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
    expect(row(partner, 4)).toEqual(fig(24));
    expect(row(staff, 4)).toEqual(fig(25));
    expect(row(partner, 3)).toEqual(fig(26));
    expect(row(staff, 3)).toEqual(fig(27));
    expect(row(partner, 2)).toEqual(fig(28));
    expect(row(staff, 2)).toEqual(fig(29));
    // The review printed this median rounded down. It is a tie between two tickets, which rounds up here.
    expect(row(partner, 1)).toEqual(fig(30));
    expect(quarterly.value('medianHoursToResolve', quarters[1], { field: 'assignedTeam', op: 'eq', value: partner }).value).toBeCloseTo(fig(31), 6);
    expect(row(staff, 1)).toEqual(fig(32));
    expect(row(partner, 0)).toEqual(fig(33));
    expect(row(staff, 0)).toEqual(fig(34));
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
    expect(topic('Printing & copiers')).toEqual(fig(35));
    expect(topic('Phishing & security reports')).toEqual(fig(36));
    expect(topic('Chromebooks')).toEqual(fig(37));
    expect(topic('Accounts & passwords').byQuarter).toEqual(fig(38));
  });

  it('gives a year that adds up to its months and says it is not complete', () => {
    const year = annual.period();
    expect(year.label).toBe(fig(39));
    expect(annual.coverage(year)).toMatchObject(fig(40));
    expect(annual.value('opened', year).value).toBe(fig(41));
    const months = subPeriods(year, 'month', annual.yearStart).filter((m) => annual.covers(m));
    expect(months).toHaveLength(fig(42));
    const before = shiftPeriod(year, -1, annual.yearStart);
    expect(annual.coverage(before)).toMatchObject(fig(43));
    expect(annual.value('opened', before).value).toBe(fig(44));
  });
});
