import { describe, expect, it } from 'vitest';
import { createEngine } from '../../src/engine/evaluate';
import { periodOf } from '../../src/engine/periods';
import { validateTemplate, type Template } from '../../src/templates/schema';

function template(raw: object): Template {
  const result = validateTemplate(raw);
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.template;
}
const at = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h);

/**
 * Six tickets, small enough to check by hand.
 *
 *      created        closed          status        hours  reply (min)  topic
 *   T1  5 Jan 09:00    5 Jan 11:00    Closed            2       30      Printing
 *   T2 20 Jan 10:00    2 Feb 10:00    Closed          312      600      Other
 *   T3  1 Feb 08:00    1 Feb 20:00    Closed           12        -      Printing
 *   T4  3 Feb 09:00    5 Feb 09:00    Closed           48      120      Other
 *   T5 10 Feb 09:00   11 Feb 08:00    In Progress       -      300      Printing   (closed once, reopened)
 *   T6 20 Feb 09:00        -          New               -        -      Other
 */
describe('counted events: tickets', () => {
  const tickets = template({
    id: 'tickets', name: 'Tickets', description: 'Hand-checked tickets', version: 1,
    fields: [
      { key: 'id', label: 'ID', type: 'text', mergeKey: true }, { key: 'created', label: 'Created', type: 'datetime' },
      { key: 'closed', label: 'Closed', type: 'datetime' }, { key: 'status', label: 'Status', type: 'text' },
      { key: 'replyMinutes', label: 'Reply', type: 'number' }, { key: 'subject', label: 'Subject', type: 'text' },
    ],
    settings: [
      { key: 'replyTarget', label: 'Reply target', type: 'number', default: 4 },
      { key: 'resolveTarget', label: 'Resolve target', type: 'number', default: 24 },
      { key: 'closedStatuses', label: 'Closed', type: 'list', default: ['Closed'] },
      { key: 'rules', label: 'Rules', type: 'keywordRules', default: [{ label: 'Printing', keywords: ['print'] }] },
    ],
    derived: [
      { kind: 'valueWhen', key: 'resolved', label: 'Resolved', source: 'closed', where: { field: 'status', op: 'in', value: { setting: 'closedStatuses' } } },
      { kind: 'duration', key: 'hours', label: 'Hours', from: 'created', to: 'resolved', unit: 'hours' },
      { kind: 'scale', key: 'replyHours', label: 'Reply hours', source: 'replyMinutes', divideBy: 60 },
      { kind: 'keywordClass', key: 'topic', label: 'Topic', sources: ['subject'], rulesSetting: 'rules' },
    ],
    metrics: [
      { kind: 'count', key: 'opened', label: 'Opened' },
      { kind: 'count', key: 'resolved', label: 'Resolved', dateField: 'resolved' },
      { kind: 'pointInTime', key: 'openAtEnd', label: 'Open at end', startField: 'created', endField: 'resolved' },
      { kind: 'pointInTime', key: 'openNow', label: 'Open now', startField: 'created', endField: 'resolved', at: 'asOf' },
      { kind: 'share', key: 'replyOnTarget', label: 'Reply on target', where: { field: 'replyHours', op: 'notEmpty' }, of: { field: 'replyHours', op: 'lte', value: { setting: 'replyTarget' } } },
      { kind: 'share', key: 'resolvedOnTarget', label: 'Resolved on target', dateField: 'resolved', of: { field: 'hours', op: 'lte', value: { setting: 'resolveTarget' } } },
      { kind: 'median', key: 'medianHours', label: 'Median hours', dateField: 'resolved', field: 'hours' },
      { kind: 'mean', key: 'meanHours', label: 'Mean hours', dateField: 'resolved', field: 'hours' },
      { kind: 'percentile', key: 'p90Hours', label: 'Slowest tenth', dateField: 'resolved', field: 'hours', p: 90 },
    ],
    views: {
      monthly: { summary: 'm', dateField: 'created', blocks: [] },
      quarterly: { summary: 'q', dateField: 'created', blocks: [] },
    },
  });
  const data = {
    fieldKeys: ['id', 'created', 'closed', 'status', 'replyMinutes', 'subject'],
    rows: [
      ['T1', at(2027, 1, 5, 9), at(2027, 1, 5, 11), 'Closed', 30, 'Cannot print'],
      ['T2', at(2027, 1, 20, 10), at(2027, 2, 2, 10), 'Closed', 600, 'Laptop'],
      ['T3', at(2027, 2, 1, 8), at(2027, 2, 1, 20), 'Closed', null, 'Printer jam'],
      ['T4', at(2027, 2, 3, 9), at(2027, 2, 5, 9), 'Closed', 120, 'Wi-Fi'],
      ['T5', at(2027, 2, 10, 9), at(2027, 2, 11, 8), 'In Progress', 300, 'Print queue'],
      ['T6', at(2027, 2, 20, 9), null, 'New', null, 'Projector'],
    ],
  };
  const engine = createEngine({ template: tickets, viewKey: 'monthly', data });
  const jan = periodOf('month', at(2027, 1, 15));
  const feb = periodOf('month', at(2027, 2, 15));

  it('works out how far the data runs and which periods are complete', () => {
    expect(engine.asOf).toBe(at(2027, 2, 20, 9));
    expect(engine.period().label).toBe('February 2027');
    expect([engine.isPartial(jan), engine.isPartial(feb)]).toEqual([false, true]);
    expect(engine.span).toEqual({ earliest: at(2027, 1, 5, 9), latest: at(2027, 2, 20, 9) });
  });

  it('counts by the date each metric is about', () => {
    expect(engine.value('opened', jan).value).toBe(2);
    expect(engine.value('opened', feb).value).toBe(4);
    // T2 was opened in January but resolved in February. T5 was reopened, so it is not resolved.
    expect(engine.value('resolved', jan).value).toBe(1);
    expect(engine.value('resolved', feb).value).toBe(3);
  });

  it('counts what was open at the end of a period, or at the end of the data', () => {
    expect(engine.value('openAtEnd', jan).value).toBe(1); // T2
    expect(engine.value('openAtEnd', feb).value).toBe(2); // T5, T6: February is not over, so as far as the data goes
    expect(engine.value('openNow', jan).value).toBe(2); // always the end of the data
  });

  it('computes shares with their numerator and denominator', () => {
    // February tickets with a reply: T4 (2 h, on target) and T5 (5 h, not).
    expect(engine.value('replyOnTarget', feb)).toEqual({ value: 0.5, rows: 2, hits: 1 });
    // Resolved in February: T2 312 h, T3 12 h, T4 48 h.
    expect(engine.value('resolvedOnTarget', feb)).toEqual({ value: 1 / 3, rows: 3, hits: 1 });
    expect(engine.value('replyOnTarget', periodOf('month', at(2026, 6, 1))).value).toBeNull();
  });

  it('computes median, mean and percentile over the same rows', () => {
    expect(engine.value('medianHours', feb).value).toBe(48);
    expect(engine.value('meanHours', feb).value).toBe(124);
    expect(engine.value('p90Hours', feb).value).toBeCloseTo(259.2, 6);
    expect(engine.value('medianHours', jan).value).toBe(2);
    expect(engine.value('medianHours', periodOf('month', at(2026, 6, 1)))).toEqual({ value: null, rows: 0 });
  });

  it('gives a series over several periods', () => {
    expect(engine.series('opened', [jan, feb]).map((r) => r.value)).toEqual([2, 4]);
  });

  it('breaks a metric down by a field, largest first', () => {
    expect(engine.breakdown('opened', feb, 'topic')).toEqual([
      { name: 'Other', result: { value: 2, rows: 2 } },
      { name: 'Printing', result: { value: 2, rows: 2 } },
    ]);
    expect(engine.breakdown('medianHours', feb, 'topic').map((g) => [g.name, g.result.value])).toEqual([
      ['Other', 180],
      ['Printing', 12],
    ]);
    // A fixed list of groups keeps its order and shows the ones with nothing.
    expect(engine.breakdown('opened', jan, 'topic', { groups: ['Printing', 'Wi-Fi'] }).map((g) => g.result.value)).toEqual([1, 0]);
  });

  it('takes an extra condition', () => {
    expect(engine.value('opened', feb, { field: 'topic', op: 'eq', value: 'Printing' }).value).toBe(2);
  });

  it('follows changed settings', () => {
    const lenient = createEngine({ template: tickets, viewKey: 'monthly', data, settings: { resolveTarget: 48 } });
    expect(lenient.value('resolvedOnTarget', feb)).toEqual({ value: 2 / 3, rows: 3, hits: 2 });
    const reopenedCounts = createEngine({ template: tickets, viewKey: 'monthly', data, settings: { closedStatuses: ['Closed', 'In Progress'] } });
    expect(reopenedCounts.value('resolved', feb).value).toBe(4);
    expect(reopenedCounts.value('openAtEnd', feb).value).toBe(1);
  });

  it('uses the view to size its periods', () => {
    const quarterly = createEngine({ template: tickets, viewKey: 'quarterly', data });
    expect(quarterly.period().label).toBe('Q1 2027');
    expect(quarterly.value('opened', quarterly.period()).value).toBe(6);
  });

  it('refuses a metric or view that is not there', () => {
    expect(() => engine.value('nope', feb)).toThrow('"nope" is not a metric in Tickets.');
    expect(() => createEngine({ template: tickets, viewKey: 'annual', data })).toThrow('Tickets has no annual view.');
  });
});

/**
 * Four budget lines in a year that starts in July.
 *
 *   Supplies  Jul  budget 100  actual  80
 *   Supplies  Aug  budget 100  actual 150   (over)
 *   Travel    Jul  budget 200  actual  50
 *   Software  Aug  budget 300  actual 300
 */
describe('summed amounts against a target: budget', () => {
  const budget = template({
    id: 'budget', name: 'Budget', description: 'Hand-checked budget', version: 1,
    fields: [
      { key: 'category', label: 'Category', type: 'text' }, { key: 'month', label: 'Month', type: 'date' },
      { key: 'budget', label: 'Budget', type: 'number' }, { key: 'actual', label: 'Actual', type: 'number' },
    ],
    settings: [{ key: 'yearStartMonth', label: 'Year starts in', type: 'month', default: 7 }],
    derived: [{ kind: 'combine', key: 'variance', label: 'Over budget by', left: 'actual', op: 'subtract', right: 'budget' }],
    metrics: [
      { kind: 'sum', key: 'budgeted', label: 'Budget', field: 'budget', format: 'currency' },
      { kind: 'sum', key: 'spent', label: 'Spent', field: 'actual', format: 'currency' },
      { kind: 'ratio', key: 'spentShare', label: 'Share of budget spent', numerator: 'spent', denominator: 'budgeted', format: 'percent' },
      { kind: 'count', key: 'linesOver', label: 'Lines over budget', where: { field: 'variance', op: 'gt', value: 0 } },
    ],
    views: { monthly: { summary: 'm', dateField: 'month', blocks: [] }, annual: { summary: 'a', dateField: 'month', blocks: [] } },
  });
  const data = {
    fieldKeys: ['category', 'month', 'budget', 'actual'],
    rows: [
      ['Supplies', at(2026, 7, 1), 100, 80],
      ['Supplies', at(2026, 8, 1), 100, 150],
      ['Travel', at(2026, 7, 1), 200, 50],
      ['Software', at(2026, 8, 1), 300, 300],
    ],
  };
  const yearly = createEngine({ template: budget, viewKey: 'annual', data });
  const year = yearly.period();
  const august = periodOf('month', at(2026, 8, 1));

  it('sums over the fiscal year', () => {
    expect(year.label).toBe('2026–27');
    expect(yearly.value('budgeted', year).value).toBe(700);
    expect(yearly.value('spent', year).value).toBe(580);
  });

  it('divides one metric by another, for the year, a month, and a category', () => {
    expect(yearly.value('spentShare', year).value).toBeCloseTo(580 / 700, 12);
    expect(yearly.value('spentShare', august).value).toBe(1.125);
    expect(yearly.breakdown('spentShare', year, 'category').map((g) => [g.name, g.result.value])).toEqual([
      ['Supplies', 1.15],
      ['Software', 1],
      ['Travel', 0.25],
    ]);
  });

  it('says there is nothing to divide by, rather than dividing by zero', () => {
    expect(yearly.value('spentShare', periodOf('month', at(2026, 12, 1))).value).toBeNull();
  });

  it('counts lines over budget using a field derived from two others', () => {
    expect(yearly.value('linesOver', year).value).toBe(1);
    expect(yearly.breakdown('spent', year, 'category').map((g) => [g.name, g.result.value])).toEqual([
      ['Software', 300],
      ['Supplies', 230],
      ['Travel', 50],
    ]);
  });
});

/**
 * Three students over four days.   P present, T tardy, A absent
 *
 *   S1  Lower   P P P A    absent 1 of 4
 *   S2  Lower   P T P P    absent 0 of 4
 *   S3  Upper   A A P P    absent 2 of 4
 */
describe('rates: attendance', () => {
  const attendance = template({
    id: 'attendance', name: 'Attendance', description: 'Hand-checked attendance', version: 1,
    fields: [
      { key: 'student', label: 'Student', type: 'text' }, { key: 'division', label: 'Division', type: 'text' },
      { key: 'date', label: 'Date', type: 'date' }, { key: 'status', label: 'Status', type: 'text' },
    ],
    settings: [{ key: 'chronic', label: 'Chronic absence at', type: 'number', default: 30, unit: '%' }],
    metrics: [
      { kind: 'share', key: 'attendanceRate', label: 'Attendance rate', of: { field: 'status', op: 'in', value: ['Present', 'Tardy'] }, format: 'percent' },
      { kind: 'share', key: 'absenceRate', label: 'Absence rate', of: { field: 'status', op: 'eq', value: 'Absent' }, format: 'percent' },
      { kind: 'count', key: 'absences', label: 'Absences', where: { field: 'status', op: 'eq', value: 'Absent' } },
      { kind: 'groupsMeeting', key: 'chronicStudents', label: 'Students chronically absent', by: 'student', metric: 'absenceRate', op: 'gte', value: { setting: 'chronic' } },
    ],
    views: { monthly: { summary: 'm', dateField: 'date', blocks: [] } },
  });
  const days = [1, 2, 3, 4].map((d) => at(2027, 3, d));
  const marks: [string, string, string][] = [['S1', 'Lower', 'PPPA'], ['S2', 'Lower', 'PTPP'], ['S3', 'Upper', 'AAPP']];
  const names = { P: 'Present', T: 'Tardy', A: 'Absent' } as const;
  const data = {
    fieldKeys: ['student', 'division', 'date', 'status'],
    rows: marks.flatMap(([student, division, pattern]) =>
      [...pattern].map((mark, i) => [student, division, days[i], names[mark as keyof typeof names]]),
    ),
  };
  const engine = createEngine({ template: attendance, viewKey: 'monthly', data });
  const march = engine.period();

  it('computes a rate overall and by division', () => {
    expect(engine.value('attendanceRate', march)).toEqual({ value: 0.75, rows: 12, hits: 9 });
    expect(engine.breakdown('attendanceRate', march, 'division').map((g) => [g.name, g.result.value])).toEqual([
      ['Lower', 0.875],
      ['Upper', 0.5],
    ]);
    expect(engine.value('absences', march).value).toBe(3);
  });

  it('counts students at or over a threshold, without naming them', () => {
    expect(engine.value('chronicStudents', march)).toEqual({ value: 1, rows: 3, hits: 1 });
    const stricter = createEngine({ template: attendance, viewKey: 'monthly', data, settings: { chronic: 25 } });
    expect(stricter.value('chronicStudents', march).value).toBe(2);
    expect(engine.value('chronicStudents', march, { field: 'division', op: 'eq', value: 'Lower' })).toEqual({ value: 0, rows: 2, hits: 0 });
  });
});
