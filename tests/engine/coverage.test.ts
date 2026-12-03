import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { parseCsvText } from '../../src/data/parse';
import { createEngine } from '../../src/engine/evaluate';
import { fillText } from '../../src/engine/facts';
import { periodOf, shiftPeriod, subPeriods } from '../../src/engine/periods';
import { buildRegistry } from '../../src/templates/registry';
import { validateTemplate, type Template, type ViewKey } from '../../src/templates/schema';

/**
 * Quarterly and annual figures on the made-up samples. As before, the expected values
 * were worked out in a separate script that reads the CSV files directly.
 */
const raw = (name: string) => JSON.parse(readFileSync(new URL(`../../templates/${name}`, import.meta.url), 'utf8'));
function load(name: string): Template {
  const result = validateTemplate(raw(name));
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.template;
}
const tickets = load('it-tickets.json');
const generic = load('generic-spreadsheet.json');

function engineFor(template: Template, sample: string, viewKey: ViewKey) {
  const table = parseCsvText(readFileSync(new URL(`../../samples/${sample}`, import.meta.url), 'utf8'));
  return createEngine({ template, viewKey, data: applyMapping(template.fields, autoMatch(template.fields, table.columns), table) });
}

describe('IT Tickets by quarter: whole months only', () => {
  const engine = engineFor(tickets, 'tickets-sample-next.csv', 'quarterly');
  const q1 = engine.period();
  const q4 = shiftPeriod(q1, -1, engine.yearStart);

  it('stops at the last finished month, and says which months a part-quarter holds', () => {
    // The data runs to 31 March, mid-afternoon, so March is not finished.
    expect(q1.label).toBe('Q1 2027');
    expect(engine.coverage(q1)).toMatchObject({ months: 2, label: 'January and February', shortLabel: 'Jan–Feb', complete: false });
    expect(engine.isPartial(q1)).toBe(true);
    expect(engine.coverage(q4)).toMatchObject({ months: 3, label: 'October to December', complete: true });
    expect(engine.isPartial(q4)).toBe(false);
  });

  it('counts only those months', () => {
    expect(engine.value('opened', q1).value).toBe(144);
    expect(engine.value('resolved', q1).value).toBe(141);
    expect(engine.value('openAtEnd', q1).value).toBe(13); // as of the end of February
    expect(engine.value('resolvedOnTarget', q1)).toMatchObject({ hits: 87, rows: 141 });
    expect(engine.value('medianHoursToResolve', q1).value).toBeCloseTo(10.683, 2);
    expect(engine.value('opened', q4).value).toBe(174);
    expect(engine.value('resolved', q4).value).toBe(175);
    expect(engine.value('openAtEnd', q4).value).toBe(10);
  });

  it('averages per month so a part-quarter compares fairly with a whole one', () => {
    expect(engine.value('openedPerMonth', q1).value).toBe(72);
    expect(engine.value('openedPerMonth', q4).value).toBe(58);
    expect(engine.breakdown('openedPerMonth', q1, 'topic')[0].result.value).toBeGreaterThan(0);
  });

  it('still counts "open now" to the true end of the data', () => {
    expect(engine.value('openNow', q1).value).toBe(16);
  });

  it('sorts tickets into teams, leaving a blank "closed by" in neither', () => {
    expect(engine.value('closedByPartner', q1)).toMatchObject({ hits: 97, rows: 141 });
    const closed = engine.breakdown('resolved', q1, 'closedByTeam');
    expect(Object.fromEntries(closed.map((g) => [g.name, g.result.value]))).toEqual({ 'Service desk': 97, 'In-house staff': 44 });
  });

  it('writes about the covered part of a period', () => {
    expect(fillText('{opened} in {period.months}, through {period.through}', { engine, period: q1 })).toBe(
      '144 in January and February, through 28 February 2027',
    );
    expect(fillText(tickets.views.quarterly!.standfirst as string, { engine, period: q1 })).toBe(
      'Q1 2027 averaged 72 tickets a month, up from 58 in Q4 2026. The open backlog stood at 13 on 28 February 2027.',
    );
  });
});

describe('IT Tickets by year', () => {
  const engine = engineFor(tickets, 'tickets-sample-next.csv', 'annual');
  const year = engine.period();

  it('labels a year in progress as partial, with the months it covers', () => {
    expect(year.label).toBe('2026–27');
    expect(engine.coverage(year)).toMatchObject({ months: 8, label: 'July to February', complete: false });
  });

  it('gives a total that is the sum of its months', () => {
    const months = subPeriods(year, 'month', engine.yearStart).filter((m) => engine.covers(m));
    const monthly = engineFor(tickets, 'tickets-sample-next.csv', 'monthly');
    const each = months.map((m) => monthly.value('opened', m).value ?? 0);
    expect(each.slice(0, 8)).toEqual([46, 156, 189, 80, 55, 39, 68, 76]);
    expect(engine.value('opened', year).value).toBe(709);
    expect(each.slice(0, 8).reduce((a, b) => a + b, 0)).toBe(709);
    expect(engine.value('resolved', year).value).toBe(703);
  });

  it('covers only part of the year before, because the data starts in April', () => {
    const before = shiftPeriod(year, -1, engine.yearStart);
    expect(engine.coverage(before)).toMatchObject({ months: 3, label: 'April to June' });
    expect(engine.value('opened', before).value).toBe(214);
  });
});

describe('a first month that is only partly there', () => {
  const data = {
    fieldKeys: ['ticketId', 'subject', 'created', 'closed', 'status', 'assignedTo', 'firstReplyMinutes'],
    rows: [
      ['A', 's', Date.UTC(2026, 9, 9, 10), null, 'New', 'x', null],
      ['B', 's', Date.UTC(2026, 10, 3, 10), null, 'New', 'x', null],
      ['C', 's', Date.UTC(2026, 11, 3, 10), null, 'New', 'x', null],
    ],
  };

  it('is left out when the report type counts whole months', () => {
    const engine = createEngine({ template: tickets, viewKey: 'monthly', data });
    const october = periodOf('month', Date.UTC(2026, 9, 15));
    expect(engine.covers(october)).toBe(false);
    expect(engine.reach?.start).toBe(Date.UTC(2026, 10, 1));
    // The October ticket is still an open ticket, so it counts in the backlog.
    expect(engine.value('openAtEnd', periodOf('month', Date.UTC(2026, 10, 15))).value).toBe(2);
  });

  it('is kept when it is the only month there is', () => {
    const engine = createEngine({ template: tickets, viewKey: 'monthly', data: { ...data, rows: [data.rows[0]] } });
    expect(engine.covers(periodOf('month', Date.UTC(2026, 9, 15)))).toBe(true);
  });

  it('is kept for report types that do not ask for whole months', () => {
    const engine = createEngine({ template: generic, viewKey: 'monthly', data: { fieldKeys: ['date', 'category'], rows: [[Date.UTC(2026, 9, 9), 'a'], [Date.UTC(2026, 10, 3), 'b']] } });
    expect(engine.covers(periodOf('month', Date.UTC(2026, 9, 15)))).toBe(true);
    expect(engine.value('entries', periodOf('month', Date.UTC(2026, 9, 15))).value).toBe(1);
  });
});

describe('Any spreadsheet on facilities work orders', () => {
  it('reads US dates and money, and reports by month', () => {
    const engine = engineFor(generic, 'generic-sample.csv', 'monthly');
    const march = engine.period();
    expect(march.label).toBe('March 2027');
    expect(engine.value('entries', march).value).toBe(35);
    expect(engine.value('entries', shiftPeriod(march, -1)).value).toBe(18);
    expect(engine.value('entries', shiftPeriod(march, -12)).value).toBe(23);
    expect(engine.value('categories', march).value).toBe(7);
    expect(engine.value('amountTotal', march).value).toBe(10343);
    expect(engine.breakdown('entries', march, 'category').slice(0, 2).map((g) => [g.name, g.result.value])).toEqual([
      ['Plumbing', 8],
      ['Heating and cooling', 7],
    ]);
  });

  it('reports by quarter and by year from the same file', () => {
    const quarterly = engineFor(generic, 'generic-sample.csv', 'quarterly');
    const q1 = quarterly.period();
    expect([q1.label, quarterly.value('entries', q1).value, quarterly.value('amountTotal', q1).value]).toEqual(['Q1 2027', 78, 25693]);
    expect(quarterly.value('entries', shiftPeriod(q1, -1, 7)).value).toBe(63);

    const annual = engineFor(generic, 'generic-sample.csv', 'annual');
    const year = annual.period();
    expect([year.label, annual.value('entries', year).value, annual.value('amountTotal', year).value]).toEqual(['2026–27', 257, 69975]);
    expect(annual.value('entries', shiftPeriod(year, -1, 7)).value).toBe(301);
    expect(annual.isPartial(year)).toBe(true);
  });

  it('leaves out what needs a column the file did not have', () => {
    const table = parseCsvText('Date,Category\n3/1/2027,Plumbing\n3/2/2027,Grounds\n');
    const engine = createEngine({ template: generic, viewKey: 'monthly', data: applyMapping(generic.fields, autoMatch(generic.fields, table.columns), table) });
    expect(engine.hasField('amount')).toBe(false);
    expect(engine.hasField('category')).toBe(true);
  });
});

describe('templates are files', () => {
  it('a copied template with a new name and one chart changed is picked up alongside the original', () => {
    const copy = structuredClone(raw('generic-spreadsheet.json'));
    copy.id = 'work-orders';
    copy.name = 'Work orders';
    copy.views.monthly.blocks.find((b: { id: string }) => b.id === 'trend').caption = 'Work orders opened each month.';
    const registry = buildRegistry({
      '../../templates/generic-spreadsheet.json': raw('generic-spreadsheet.json'),
      '../../templates/it-tickets.json': raw('it-tickets.json'),
      '../../templates/work-orders.json': copy,
    });
    expect(registry.rejected).toEqual([]);
    expect(registry.templates.map((t) => t.name)).toEqual(['Any spreadsheet', 'IT Tickets', 'Work orders']);
  });
});
