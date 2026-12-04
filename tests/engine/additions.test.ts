import { describe, expect, it } from 'vitest';
import { deriveRows } from '../../src/engine/derive';
import { createEngine } from '../../src/engine/evaluate';
import { matches } from '../../src/engine/filter';
import { periodOf, shiftPeriod, subPeriods, yearEarlier } from '../../src/engine/periods';
import { validateTemplate, type Template } from '../../src/templates/schema';

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

function template(raw: unknown): Template {
  const checked = validateTemplate(raw);
  if (!checked.ok) throw new Error(checked.problems.join('\n'));
  return checked.template;
}

describe('weeks', () => {
  it('start on Monday and name themselves by that day', () => {
    // 4 November 2026 is a Wednesday.
    const week = periodOf('week', day(2026, 11, 4) + 3_600_000);
    expect(week.start).toBe(day(2026, 11, 2));
    expect(week.end).toBe(day(2026, 11, 9));
    expect(week.label).toBe('Week of 2 November 2026');
    expect(week.shortLabel).toBe('2 Nov');
    expect(periodOf('week', day(2026, 11, 8)).start).toBe(day(2026, 11, 2));
    expect(periodOf('week', day(2026, 11, 9)).start).toBe(day(2026, 11, 9));
  });

  it('step by seven days and split a month into the weeks that touch it', () => {
    const week = periodOf('week', day(2026, 11, 4));
    expect(shiftPeriod(week, 1).start).toBe(day(2026, 11, 9));
    expect(shiftPeriod(week, -1).start).toBe(day(2026, 10, 26));
    expect(yearEarlier(week).start).toBe(day(2025, 11, 3));
    const november = periodOf('month', day(2026, 11, 15));
    // 1 November 2026 is a Sunday, so the first week begins in October.
    expect(subPeriods(november, 'week').map((w) => w.shortLabel)).toEqual(['26 Oct', '2 Nov', '9 Nov', '16 Nov', '23 Nov', '30 Nov']);
  });
});

const budgetTemplate = template({
  id: 'budget-test',
  name: 'Budget test',
  description: 'For tests.',
  version: 1,
  fields: [
    { key: 'category', label: 'Category', type: 'text', required: true },
    { key: 'budget', label: 'Budget', type: 'number', required: true },
    { key: 'actual', label: 'Actual', type: 'number', required: true },
    { key: 'month', label: 'Month', type: 'date' },
  ],
  asOfWhere: { all: [{ field: 'actual', op: 'notEmpty' }, { field: 'actual', op: 'ne', value: 0 }] },
  metrics: [
    { kind: 'sum', key: 'budget', label: 'Budget', field: 'budget', wholePeriod: true, format: 'currency' },
    { kind: 'sum', key: 'spent', label: 'Spent', field: 'actual', format: 'currency' },
    { kind: 'difference', key: 'remaining', label: 'Remaining', of: 'budget', minus: 'spent', format: 'currency' },
    { kind: 'ratio', key: 'percentSpent', label: 'Spent', numerator: 'spent', denominator: 'budget', format: 'percent' },
    { kind: 'elapsed', key: 'elapsed', label: 'Year gone', format: 'percent' },
    { kind: 'groupsMeeting', key: 'over', label: 'Over budget', by: 'category', metric: 'remaining', op: 'lt', value: 0 },
  ],
  views: {
    monthly: { summary: 'm', dateField: 'month', needs: ['month'], blocks: [] },
    annual: { summary: 'a', dateField: 'month', blocks: [] },
  },
});

describe('a budget with a row per line per month', () => {
  // A July-to-June year. Twelve months of budget; actuals for July to November only.
  const rows: (string | number | null)[][] = [];
  for (let i = 0; i < 12; i++) {
    const at = Date.UTC(2026, 6 + i, 1);
    rows.push(['Software', 1000, i < 5 ? 900 : null, at]);
    rows.push(['Travel', 200, i < 5 ? 300 : 0, at]);
  }
  const data = { fieldKeys: ['category', 'budget', 'actual', 'month'], rows };
  const engine = createEngine({ template: budgetTemplate, viewKey: 'annual', data });
  const year = engine.period();

  it('runs through the last month with spending, and to the end of it', () => {
    expect(engine.undated).toBe(false);
    expect(engine.asOf).toBe(day(2026, 12, 1) - 1);
    expect(year.label).toBe('2026–27');
  });

  it('sets the whole year’s budget against spending so far', () => {
    expect(engine.value('budget', year).value).toBe(14_400);
    expect(engine.value('spent', year).value).toBe(6_000);
    expect(engine.value('remaining', year).value).toBe(8_400);
    expect(engine.value('percentSpent', year).value).toBeCloseTo(6_000 / 14_400, 10);
  });

  it('says how much of the year has passed', () => {
    // 1 July to 30 November is 153 of 365 days.
    expect(engine.value('elapsed', year).value).toBeCloseTo(153 / 365, 10);
    const monthly = createEngine({ template: budgetTemplate, viewKey: 'monthly', data });
    expect(monthly.value('elapsed', monthly.period()).value).toBe(1);
  });

  it('counts the categories that have spent more than their budget', () => {
    const groups = engine.breakdown('remaining', year, 'category');
    expect(groups.map((g) => [g.name, g.result.value])).toEqual([
      ['Software', 7_500],
      ['Travel', 900],
    ]);
    const monthly = createEngine({ template: budgetTemplate, viewKey: 'monthly', data });
    expect(monthly.value('over', monthly.period())).toEqual({ value: 1, rows: 2, hits: 1 });
  });

  it('shows the budget for months to come, and no spending there', () => {
    const march = periodOf('month', day(2027, 3, 10));
    expect(engine.covers(march)).toBe(false);
    expect(engine.covers(march, 'budget')).toBe(true);
    expect(engine.covers(march, 'spent')).toBe(false);
    expect(engine.value('budget', march).value).toBe(1_200);
    expect(engine.covers(periodOf('month', day(2027, 7, 10)), 'budget')).toBe(false);
  });
});

describe('a budget file with no dates', () => {
  const data = {
    fieldKeys: ['category', 'budget', 'actual'],
    rows: [
      ['Software', 12_000, 4_500],
      ['Travel', 2_400, 2_600],
    ],
  };
  const loadedAt = day(2026, 12, 2) + 10 * 3_600_000;
  const engine = createEngine({ template: budgetTemplate, viewKey: 'annual', data, loadedAt });

  it('counts every row toward the year that holds the day it was loaded', () => {
    expect(engine.undated).toBe(true);
    expect(engine.asOf).toBe(loadedAt);
    const year = engine.period();
    expect(year.label).toBe('2026–27');
    expect(engine.value('budget', year).value).toBe(14_400);
    expect(engine.value('spent', year).value).toBe(7_100);
    expect(engine.value('over', year).value).toBe(1);
    expect(engine.hasField('month')).toBe(false);
  });

  it('measures the year gone from the day it was loaded', () => {
    const year = engine.period();
    expect(engine.value('elapsed', year).value).toBeCloseTo((loadedAt + 1 - year.start) / (year.end - year.start), 10);
  });
});

describe('template checks for the newer parts', () => {
  const base = {
    id: 'x',
    name: 'X',
    description: 'X',
    version: 1,
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'amount', label: 'Amount', type: 'number' },
    ],
    settings: [{ key: 'names', label: 'Show names', type: 'boolean', default: false }],
    derived: [{ kind: 'weekday', key: 'weekday', label: 'Day', source: 'date' }],
    metrics: [{ kind: 'count', key: 'rows', label: 'Rows' }],
    views: { monthly: { summary: 's', dateField: 'date', blocks: [] as unknown[] } },
  };

  it('accepts a weekday field, a fixed group order and a block behind a setting', () => {
    const ok = validateTemplate({
      ...base,
      views: {
        monthly: {
          summary: 's',
          dateField: 'date',
          blocks: [
            { kind: 'bars', id: 'days', caption: 'By day', metric: 'rows', by: 'weekday', groups: ['Monday', 'Tuesday'], showWhen: 'names' },
            { kind: 'lines', id: 'weeks', caption: 'By week', series: [{ metric: 'rows', label: 'Rows' }], range: { each: 'week' } },
          ],
        },
      },
    });
    expect(ok.ok).toBe(true);
  });

  it('names what is wrong', () => {
    const bad = validateTemplate({
      ...base,
      asOfWhere: { field: 'weekday', op: 'notEmpty' },
      metrics: [...base.metrics, { kind: 'difference', key: 'gap', label: 'Gap', of: 'rows', minus: 'nothing' }],
      views: {
        monthly: {
          summary: 's',
          dateField: 'date',
          needs: ['missing'],
          blocks: [{ kind: 'narrative', id: 'n', title: 'N', showWhen: 'absent' }],
        },
      },
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.problems).toEqual(
      expect.arrayContaining([
        'asOfWhere: "weekday" is not a field from the file',
        'metrics.gap: "nothing" is not a metric in this template',
        'views.monthly.needs: "missing" is not a field in this template',
        'views.monthly.blocks.n: "absent" is not a setting in this template',
      ]),
    );
  });

  it('gives the day of the week', () => {
    const checked = validateTemplate(base);
    if (!checked.ok) throw new Error(checked.problems.join('\n'));
    const engine = createEngine({
      template: checked.template,
      viewKey: 'monthly',
      data: { fieldKeys: ['date'], rows: [[day(2026, 11, 2)], [day(2026, 11, 6)]] },
    });
    expect(engine.rows.map((row) => row.weekday)).toEqual(['Monday', 'Friday']);
  });
});

describe('a field set against another field', () => {
  it('compares two fields of the same row, without regard to case', () => {
    const differs = { field: 'a', op: 'ne' as const, value: { field: 'b' } };
    expect(matches(differs, { a: 'Lower', b: 'Middle' }, {})).toBe(true);
    expect(matches(differs, { a: 'Lower', b: 'lower ' }, {})).toBe(false);
    expect(matches({ field: 'a', op: 'gt', value: { field: 'b' } }, { a: 5, b: 3 }, {})).toBe(true);
    // A field the file did not bring compares as empty.
    expect(matches({ field: 'a', op: 'eq', value: { field: 'missing' } }, { a: null }, {})).toBe(true);
    expect(matches(differs, { a: 'Lower' }, {})).toBe(true);
  });

  it('must name a field the template has', () => {
    const checked = validateTemplate({ ...usualTemplate, metrics: [{ kind: 'count', key: 'odd', label: 'Odd', where: { field: 'division', op: 'ne', value: { field: 'nowhere' } } }] });
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.problems.join('\n')).toContain('"nowhere"');
  });
});

const usualTemplate = {
  version: 1,
  id: 'usual',
  name: 'Usual',
  description: 'A list with a grade and a division.',
  fields: [
    { key: 'grade', label: 'Grade', type: 'text', required: true },
    { key: 'division', label: 'Division', type: 'text', required: false },
  ],
  settings: [],
  derived: [{ kind: 'usualFor', key: 'usual', label: 'Usual division', source: 'division', by: 'grade' }],
  metrics: [
    { kind: 'count', key: 'rows', label: 'Rows' },
    { kind: 'count', key: 'off', label: 'Off', zeroIsBlank: true, where: { all: [{ field: 'division', op: 'notEmpty' }, { field: 'division', op: 'ne', value: { field: 'usual' } }] } },
  ],
  views: { annual: { label: 'Whole list', summary: 'Everything.', title: 'Usual', blocks: [{ kind: 'keyFigures', id: 'figures', figures: [{ metric: 'rows' }] }] } },
};

describe('the usual value for a group', () => {
  const usual = (pairs: [string | null, string | null][]) =>
    deriveRows(template(usualTemplate), { fieldKeys: ['grade', 'division'], rows: pairs } as never, {}, 0).map((row) => row.usual);

  it('is what most rows of the group have, as first written', () => {
    expect(usual([['5', 'Lower'], ['5', 'lower'], ['5', 'Middle'], ['8', 'Middle']])).toEqual(['Lower', 'Lower', 'Lower', 'Middle']);
  });

  it('leaves a row its own value when the group is tied or has no group', () => {
    expect(usual([['3', 'Lower'], ['3', 'Middle'], [null, 'Upper'], ['', 'Lower']])).toEqual(['Lower', 'Middle', 'Upper', 'Lower']);
  });

  it('fills a blank from the rest of the group, and stays blank when nobody in the group has one', () => {
    expect(usual([['10', 'Upper'], ['10', null], ['11', null], ['11', '']])).toEqual(['Upper', 'Upper', null, null]);
  });

  it('must name fields the template has', () => {
    const checked = validateTemplate({ ...usualTemplate, derived: [{ kind: 'usualFor', key: 'usual', label: 'Usual', source: 'division', by: 'nowhere' }] });
    expect(checked.ok).toBe(false);
  });
});

describe('a count that is blank when it is zero', () => {
  const engineFor = (rows: [string, string][]) => createEngine({ template: template(usualTemplate), viewKey: 'annual', data: { fieldKeys: ['grade', 'division'], rows } as never });

  it('has no value when nothing is counted, and a number when something is', () => {
    const none = engineFor([['5', 'Lower'], ['5', 'Lower']]);
    expect(none.value('off', none.period()).value).toBeNull();
    expect(none.value('rows', none.period()).value).toBe(2);
    const one = engineFor([['5', 'Lower'], ['5', 'Lower'], ['5', 'Middle']]);
    expect(one.value('off', one.period()).value).toBe(1);
  });
});
