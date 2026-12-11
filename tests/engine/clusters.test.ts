import { describe, expect, it } from 'vitest';
import { findClusters } from '../../src/engine/clusters';
import { createEngine } from '../../src/engine/evaluate';
import type { Row } from '../../src/engine/filter';
import { periodOf } from '../../src/engine/periods';
import { validateTemplate, type Template } from '../../src/templates/schema';

const DAY = 86_400_000;
/** A day in November 2031. Day 31 and on run into December. */
const nov = (d: number, hour = 0) => Date.UTC(2031, 10, d, hour);
const entry = (d: number, illness = 'Flu', grade = 'K', hour = 0): Row => ({ date: nov(d, hour), illness, grade });
const rule = { by: ['illness', 'grade'], dateField: 'date', size: 3, days: 7 };
/** Each cluster as [illness, grade, rows, first day of November, last day]. */
const summary = (rows: Row[], given = rule) =>
  findClusters(rows, given).map((c) => [...c.groups, c.rows.length, (c.first - nov(1)) / DAY + 1, (c.last - nov(1)) / DAY + 1]);

describe('findClusters', () => {
  it('needs the full number of rows', () => {
    // Three on three days running is a cluster of three. Two is one short.
    expect(summary([entry(3), entry(4), entry(5)])).toEqual([['Flu', 'K', 3, 3, 5]]);
    expect(summary([entry(3), entry(4)])).toEqual([]);
  });

  it('counts the days in a row, first and last included', () => {
    // The 3rd to the 9th is seven days: 3, 4, 5, 6, 7, 8, 9.
    expect(summary([entry(3), entry(6), entry(9)])).toEqual([['Flu', 'K', 3, 3, 9]]);
    // The 3rd to the 10th is eight.
    expect(summary([entry(3), entry(6), entry(10)])).toEqual([]);
    // The same three rows are a cluster once the rule allows eight days.
    expect(summary([entry(3), entry(6), entry(10)], { ...rule, days: 8 })).toEqual([['Flu', 'K', 3, 3, 10]]);
  });

  it('counts several rows on one day', () => {
    expect(summary([entry(9), entry(9), entry(9), entry(9)])).toEqual([['Flu', 'K', 4, 9, 9]]);
    expect(summary([entry(9), entry(9), entry(9)], { ...rule, days: 1 })).toEqual([['Flu', 'K', 3, 9, 9]]);
    expect(summary([entry(9), entry(9), entry(10)], { ...rule, days: 1 })).toEqual([]);
  });

  it('goes by the day, not the time of day', () => {
    // Late on the 9th is still the 9th: seven days from the 3rd.
    expect(summary([entry(3, 'Flu', 'K', 8), entry(6), entry(9, 'Flu', 'K', 23)])).toEqual([['Flu', 'K', 3, 3, 9]]);
  });

  it('makes one cluster of runs that share a row', () => {
    // 1, 2, 3 is a run. So is 2, 3, 8 (seven days) and 3, 8, 9 (seven days). Each shares rows with
    // the one before, so it is one cluster of five that lasted nine days, longer than the rule's seven.
    expect(summary([entry(1), entry(2), entry(3), entry(8), entry(9)])).toEqual([['Flu', 'K', 5, 1, 9]]);
    // Rows given out of order are put in order first.
    expect(summary([entry(9), entry(1), entry(8), entry(3), entry(2)])).toEqual([['Flu', 'K', 5, 1, 9]]);
  });

  it('makes two clusters of two runs with a gap that no run bridges', () => {
    // 1, 2, 3 and 20, 21, 22. No three rows next to each other in date order bridge the 3rd and the 20th.
    expect(summary([entry(1), entry(2), entry(3), entry(20), entry(21), entry(22)])).toEqual([
      ['Flu', 'K', 3, 1, 3],
      ['Flu', 'K', 3, 20, 22],
    ]);
    // A row in the gap that belongs to no run joins neither: 3, 11, 20 are 18 days apart.
    expect(summary([entry(1), entry(2), entry(3), entry(11), entry(20), entry(21), entry(22)])).toEqual([
      ['Flu', 'K', 3, 1, 3],
      ['Flu', 'K', 3, 20, 22],
    ]);
  });

  it('keeps each illness and each grade apart', () => {
    // Two in kindergarten and two in first grade are four cases of flu and no cluster.
    expect(summary([entry(3), entry(4), entry(3, 'Flu', '1st'), entry(4, 'Flu', '1st')])).toEqual([]);
    // Two of flu and two of strep in one grade are no cluster either.
    expect(summary([entry(3), entry(4), entry(3, 'Strep'), entry(4, 'Strep')])).toEqual([]);
    // Both begin on the 3rd; the one that ends first is listed first.
    expect(summary([entry(3), entry(4), entry(5), entry(3, 'Flu', '1st'), entry(4, 'Flu', '1st'), entry(3, 'Strep'), entry(4, 'Strep'), entry(4, 'Strep')])).toEqual([
      ['Strep', 'K', 3, 3, 4],
      ['Flu', 'K', 3, 3, 5],
    ]);
  });

  it('treats a group written with other capitals or spaces as the same group, and names it as first written', () => {
    expect(summary([entry(3, 'Flu', 'K'), entry(4, 'flu ', ' k'), entry(5, 'FLU', 'K')])).toEqual([['Flu', 'K', 3, 3, 5]]);
  });

  it('leaves out rows with no date or with nothing in a shared field', () => {
    const rows: Row[] = [entry(3), entry(4), { date: null, illness: 'Flu', grade: 'K' }, { date: nov(5), illness: 'Flu', grade: '' }, { date: nov(5), illness: null, grade: 'K' }];
    expect(summary(rows)).toEqual([]);
    expect(summary([...rows, entry(5)])).toEqual([['Flu', 'K', 3, 3, 5]]);
  });

  it('can share one field only', () => {
    const rows = [entry(3, 'Flu', 'K'), entry(4, 'Flu', '1st'), entry(5, 'Flu', '2nd')];
    expect(summary(rows)).toEqual([]);
    expect(findClusters(rows, { ...rule, by: ['illness'] }).map((c) => [c.groups, c.rows.length])).toEqual([[['Flu'], 3]]);
  });

  it('lists clusters earliest first', () => {
    const found = summary([entry(20, 'Strep'), entry(21, 'Strep'), entry(22, 'Strep'), entry(3), entry(4), entry(5)]);
    expect(found.map((c) => c[0])).toEqual(['Flu', 'Strep']);
  });

  it('never takes a pair, or a rule that is not a number, for a cluster', () => {
    // A size under two is read as two.
    expect(summary([entry(3)], { ...rule, size: 1 })).toEqual([]);
    expect(summary([entry(3), entry(4)], { ...rule, size: 1 })).toEqual([['Flu', 'K', 2, 3, 4]]);
    expect(summary([entry(3), entry(4), entry(5)], { ...rule, size: Number.NaN })).toEqual([]);
    expect(summary([entry(3), entry(4), entry(5)], { ...rule, days: Number.NaN })).toEqual([]);
  });
});

function template(raw: unknown): Template {
  const checked = validateTemplate(raw);
  if (!checked.ok) throw new Error(checked.problems.join('\n'));
  return checked.template;
}
const problems = (raw: unknown) => {
  const checked = validateTemplate(raw);
  return checked.ok ? [] : checked.problems;
};

const raw = {
  id: 'clusters-test',
  name: 'Clusters test',
  description: 'For tests.',
  version: 1,
  fields: [
    { key: 'date', label: 'Date notified', type: 'date', required: true },
    { key: 'illness', label: 'Illness', type: 'text', required: true },
    { key: 'grade', label: 'Grade', type: 'text' },
    { key: 'notified', label: 'Notified', type: 'text' },
  ],
  settings: [
    { key: 'clusterSize', label: 'Entries that make a cluster', type: 'number', default: 3 },
    { key: 'clusterDays', label: 'Within this many days', type: 'number', default: 7 },
  ],
  metrics: [
    { kind: 'count', key: 'entries', label: 'Entries' },
    {
      kind: 'clusters',
      key: 'clusters',
      label: 'Clusters',
      by: ['illness', 'grade'],
      size: { setting: 'clusterSize' },
      days: { setting: 'clusterDays' },
      where: { field: 'illness', op: 'notIn', value: ['Other', 'Not infectious'] },
    },
  ],
  views: {
    monthly: {
      summary: 'm',
      dateField: 'date',
      blocks: [
        {
          kind: 'clusters',
          id: 'watch',
          caption: 'Clusters',
          metric: 'clusters',
          countLabel: 'Entries',
          also: { label: 'Notified', where: { field: 'notified', op: 'eq', value: 'Yes' } },
          empty: 'None.',
        },
      ],
    },
    annual: { summary: 'a', dateField: 'date', blocks: [] },
  },
};

describe('a count of clusters', () => {
  const t = template(raw);
  const fieldKeys = ['date', 'illness', 'grade', 'notified'];
  const row = (d: number, illness: string, grade: string | null, notified = 'No') => [nov(d), illness, grade, notified];
  const data = {
    fieldKeys,
    rows: [
      // Four of flu in kindergarten from the 9th to the 12th.
      row(9, 'Flu', 'K', 'Yes'), row(9, 'Flu', 'K', 'Yes'), row(10, 'Flu', 'K', 'Yes'), row(12, 'Flu', 'K'),
      // Three of strep in fifth grade over nine days, the 2nd to the 10th: not within seven.
      row(2, 'Strep', '5th'), row(6, 'Strep', '5th'), row(10, 'Strep', '5th'),
      // Three of lice in second grade across the month's end: 28 and 29 November, 1 December.
      row(28, 'Lice', '2nd'), row(29, 'Lice', '2nd'), row(31, 'Lice', '2nd'),
      // Three of "Other" in first grade in one week, which is never a cluster.
      row(16, 'Other', '1st'), row(17, 'Other', '1st'), row(18, 'Other', '1st'),
      // Something in October and something later in December, so both months are covered.
      row(-20, 'Fever', '3rd'), row(45, 'Fever', '3rd'),
    ],
  };
  const engine = createEngine({ template: t, viewKey: 'monthly', data });
  const october = periodOf('month', nov(-20));
  const november = periodOf('month', nov(15));
  const december = periodOf('month', nov(40));
  const listed = (e: typeof engine, period: typeof november) => e.clusters('clusters', period).map((c) => [...c.groups, c.rows.length]);

  it('counts the run inside a week, and not the one spread over nine days', () => {
    expect(engine.value('clusters', november)).toEqual({ value: 2, rows: 7 });
    expect(listed(engine, november)).toEqual([['Flu', 'K', 4], ['Lice', '2nd', 3]]);
    expect(engine.value('clusters', october).value).toBe(0);
  });

  it('counts a cluster that crosses a month’s end in both months, and gives it whole in each', () => {
    expect(listed(engine, december)).toEqual([['Lice', '2nd', 3]]);
    const lice = engine.clusters('clusters', december)[0];
    expect(lice.first).toBe(nov(28));
    expect(lice.last).toBe(nov(31));
    // The year counts it once.
    const yearly = createEngine({ template: t, viewKey: 'annual', data });
    expect(yearly.value('clusters', yearly.period()).value).toBe(2);
  });

  it('follows the rule as it is changed', () => {
    // 3 within 10 days: the strep run of nine days is now a cluster.
    const wider = createEngine({ template: t, viewKey: 'monthly', data, settings: { clusterDays: 10 } });
    expect(listed(wider, november)).toEqual([['Strep', '5th', 3], ['Flu', 'K', 4], ['Lice', '2nd', 3]]);
    // 4 within 7 days: only the flu.
    const four = createEngine({ template: t, viewKey: 'monthly', data, settings: { clusterSize: 4 } });
    expect(listed(four, november)).toEqual([['Flu', 'K', 4]]);
    // 5: none.
    const five = createEngine({ template: t, viewKey: 'monthly', data, settings: { clusterSize: 5, clusterDays: 10 } });
    expect(five.value('clusters', november).value).toBe(0);
    expect(five.clusters('clusters', november)).toEqual([]);
  });

  it('never makes a cluster of a group the template leaves out', () => {
    expect(listed(engine, november).some((c) => c[0] === 'Other')).toBe(false);
    const open = structuredClone(raw);
    delete (open.metrics[1] as { where?: unknown }).where;
    expect(listed(createEngine({ template: template(open), viewKey: 'monthly', data }), november)).toEqual([
      ['Flu', 'K', 4],
      ['Other', '1st', 3],
      ['Lice', '2nd', 3],
    ]);
  });

  it('can be counted for one grade', () => {
    expect(engine.value('clusters', november, { field: 'grade', op: 'eq', value: 'K' }).value).toBe(1);
    expect(engine.breakdown('clusters', november, 'grade').filter((g) => g.result.value).map((g) => [g.name, g.result.value])).toEqual([
      ['2nd', 1],
      ['K', 1],
    ]);
  });

  it('is a total, so part of a month is not set against a whole one', () => {
    // The data ends on 15 December, so December's count may yet grow.
    expect(engine.isPartial(december)).toBe(true);
    expect(engine.comparable('clusters', december, november)).toBe(false);
    // November and October are both whole.
    expect(engine.comparable('clusters', november, october)).toBe(true);
  });

  it('has no value when the file brought no grade column', () => {
    const noGrade = { fieldKeys: ['date', 'illness'], rows: data.rows.map((r) => r.slice(0, 2)) };
    const bare = createEngine({ template: t, viewKey: 'monthly', data: noGrade });
    expect(bare.value('clusters', november).value).toBeNull();
    expect(bare.clusters('clusters', november)).toEqual([]);
  });

  it('gives its list only for a metric that counts clusters', () => {
    expect(() => engine.clusters('entries', november)).toThrow('not a count of clusters');
  });
});

describe('template checks for clusters', () => {
  const changed = (change: (t: typeof raw) => void) => {
    const copy = structuredClone(raw);
    change(copy);
    return problems(copy).join(' | ');
  };

  it('accept the template as written', () => {
    expect(problems(raw)).toEqual([]);
  });

  it('refuse a field or setting that is not there', () => {
    expect(changed((t) => ((t.metrics[1] as { by: string[] }).by = ['illness', 'room']))).toContain('"room" is not a field');
    expect(changed((t) => ((t.metrics[1] as { size: unknown }).size = { setting: 'howMany' }))).toContain('"howMany" is not a setting');
  });

  it('refuse a size under two and a rule of no days', () => {
    expect(changed((t) => ((t.metrics[1] as { size: unknown }).size = 1))).not.toBe('');
    expect(changed((t) => ((t.metrics[1] as { days: unknown }).days = 0))).not.toBe('');
  });

  it('refuse a list of clusters that names some other kind of figure', () => {
    expect(changed((t) => ((t.views.monthly.blocks[0] as { metric: string }).metric = 'entries'))).toContain('"entries" is not a count of clusters');
  });

  it('refuse a rate made from a count of clusters', () => {
    expect(
      changed((t) => (t.metrics as unknown[]).push({ kind: 'ratio', key: 'rate', label: 'Rate', numerator: 'clusters', denominator: 'entries' })),
    ).toContain('cannot be used inside a ratio');
  });
});
