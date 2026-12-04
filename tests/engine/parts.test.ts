import { describe, expect, it } from 'vitest';
import { mean, median, percentile, sum } from '../../src/engine/aggregate';
import { classifyByKeywords, deriveRows, latestMoment } from '../../src/engine/derive';
import { matches, type Row } from '../../src/engine/filter';
import { validateTemplate, type Filter, type Template } from '../../src/templates/schema';

describe('aggregate', () => {
  it('handles empty lists by saying there is nothing to report', () => {
    expect([sum([]), mean([]), median([]), percentile([], 90)]).toEqual([null, null, null, null]);
  });

  it('computes sums, means, medians and percentiles', () => {
    expect(sum([1, 2, 3.5])).toBe(6.5);
    expect(mean([2, 4, 9])).toBe(5);
    expect(median([312, 12, 48])).toBe(48);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(percentile([10, 20, 30, 40, 50], 90)).toBe(46);
    expect(percentile([7], 90)).toBe(7);
  });
});

describe('filters', () => {
  const row: Row = { status: 'Closed', hours: 12, tags: ['print', 'av'], note: '  ', owner: null };
  const settings = { target: 24, closed: ['closed', 'Resolved'] };
  const pass = (filter: Filter) => matches(filter, row, settings);

  it('compares text without regard to case, and numbers by size', () => {
    expect(pass({ field: 'status', op: 'eq', value: 'closed' })).toBe(true);
    expect(pass({ field: 'status', op: 'ne', value: 'New' })).toBe(true);
    expect(pass({ field: 'hours', op: 'lte', value: 12 })).toBe(true);
    expect(pass({ field: 'hours', op: 'lt', value: 12 })).toBe(false);
    expect(pass({ field: 'hours', op: 'between', value: [12, 24] })).toBe(true);
    expect(pass({ field: 'hours', op: 'gt', value: 168 })).toBe(false);
  });

  it('reads values from settings', () => {
    expect(pass({ field: 'hours', op: 'lte', value: { setting: 'target' } })).toBe(true);
    expect(pass({ field: 'status', op: 'in', value: { setting: 'closed' } })).toBe(true);
    expect(pass({ field: 'status', op: 'notIn', value: { setting: 'closed' } })).toBe(false);
  });

  it('treats a list field as matching any of its items', () => {
    expect(pass({ field: 'tags', op: 'eq', value: 'AV' })).toBe(true);
    expect(pass({ field: 'tags', op: 'in', value: ['wifi', 'print'] })).toBe(true);
    expect(pass({ field: 'tags', op: 'notIn', value: ['wifi'] })).toBe(true);
  });

  it('knows empty from filled, and never lets an empty value pass a size test', () => {
    expect(pass({ field: 'owner', op: 'isEmpty' })).toBe(true);
    expect(pass({ field: 'note', op: 'isEmpty' })).toBe(true);
    expect(pass({ field: 'missing', op: 'isEmpty' })).toBe(true);
    expect(pass({ field: 'tags', op: 'notEmpty' })).toBe(true);
    expect(pass({ field: 'owner', op: 'lte', value: 5 })).toBe(false);
    expect(pass({ field: 'owner', op: 'ne', value: 'x' })).toBe(true);
  });

  it('combines conditions', () => {
    expect(pass({ all: [{ field: 'status', op: 'eq', value: 'Closed' }, { field: 'hours', op: 'lt', value: 24 }] })).toBe(true);
    expect(pass({ any: [{ field: 'status', op: 'eq', value: 'New' }, { field: 'hours', op: 'gt', value: 100 }] })).toBe(false);
    expect(pass({ not: { field: 'status', op: 'eq', value: 'New' } })).toBe(true);
  });
});

describe('classifyByKeywords', () => {
  const rules = [
    { label: 'Chromebooks', keywords: ['chromebook', ' chrome book '] },
    { label: 'Printing', keywords: ['print', 'toner'] },
    { label: 'Laptops', keywords: ['laptop', 'book'] },
  ];

  it('takes the first rule that matches, top to bottom', () => {
    expect(classifyByKeywords('Chromebook will not print', rules, 'Other')).toBe('Chromebooks');
    expect(classifyByKeywords('My notebook', rules, 'Other')).toBe('Laptops');
  });

  it('ignores case and spaces around keywords, and matches inside words', () => {
    expect(classifyByKeywords('PRINTER jam', rules, 'Other')).toBe('Printing');
    expect(classifyByKeywords('New Chrome Book please', rules, 'Other')).toBe('Chromebooks');
  });

  it('falls back when nothing matches', () => {
    expect(classifyByKeywords('Lunch menu', rules, 'Other')).toBe('Other');
    expect(classifyByKeywords('anything', [{ label: 'Empty', keywords: ['', '  '] }], 'Other')).toBe('Other');
  });
});

describe('derived fields', () => {
  const HOUR = 3_600_000;
  const created = Date.UTC(2027, 1, 1, 8);
  const result = validateTemplate({
    id: 'd', name: 'D', description: 'Derived field test', version: 1,
    fields: [
      { key: 'created', label: 'Created', type: 'datetime' }, { key: 'closed', label: 'Closed', type: 'datetime' },
      { key: 'status', label: 'Status', type: 'text' }, { key: 'subject', label: 'Subject', type: 'text' },
      { key: 'tags', label: 'Tags', type: 'list' }, { key: 'minutes', label: 'Minutes', type: 'number' },
      { key: 'budget', label: 'Budget', type: 'number' }, { key: 'actual', label: 'Actual', type: 'number' },
      { key: 'email', label: 'Email', type: 'text' },
    ],
    settings: [
      { key: 'rules', label: 'Rules', type: 'keywordRules', default: [{ label: 'Printing', keywords: ['print'] }] },
      { key: 'domain', label: 'Domain', type: 'text', default: 'example.edu' },
      { key: 'closed', label: 'Closed', type: 'list', default: ['Closed'] },
    ],
    derived: [
      { kind: 'valueWhen', key: 'resolved', label: 'Resolved', source: 'closed', where: { field: 'status', op: 'in', value: { setting: 'closed' } } },
      { kind: 'duration', key: 'hours', label: 'Hours', from: 'created', to: 'resolved', unit: 'hours' },
      { kind: 'scale', key: 'replyHours', label: 'Reply hours', source: 'minutes', divideBy: 60 },
      { kind: 'keywordClass', key: 'topic', label: 'Topic', sources: ['subject', 'tags'], rulesSetting: 'rules' },
      { kind: 'age', key: 'ageDays', label: 'Age', from: 'created', unit: 'days' },
      { kind: 'bucket', key: 'band', label: 'Band', source: 'ageDays', edges: [7, 14], labels: ['0 to 7', '8 to 14', 'Over 14'] },
      { kind: 'combine', key: 'variance', label: 'Variance', left: 'actual', op: 'subtract', right: 'budget' },
      { kind: 'valueMap', key: 'state', label: 'State', source: 'status', map: { Closed: 'Done', New: 'Open' }, fallback: 'Open' },
      { kind: 'emailDomainClass', key: 'who', label: 'Who', source: 'email', domainSetting: 'domain', match: 'Staff', other: 'Outside' },
    ],
    views: { monthly: { summary: 's', dateField: 'created', blocks: [] } },
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  const template: Template = result.template;
  const settings = Object.fromEntries(template.settings.map((s) => [s.key, s.default]));
  const data = {
    fieldKeys: ['created', 'closed', 'status', 'subject', 'tags', 'minutes', 'budget', 'actual', 'email'],
    rows: [
      [created, created + 12 * HOUR, 'Closed', 'Projector', ['printing'], 90, 100, 150, 'a@example.edu'],
      [created, created + 12 * HOUR, 'In Progress', 'Laptop', [], null, 100, null, 'b@mail.example.edu'],
      [created - 9 * 24 * HOUR - HOUR, null, 'new', 'Printer jam', [], 30, 0, 0, 'c@elsewhere.org'],
    ],
  };
  const asOf = created + 16 * HOUR; // midnight at the end of the same day
  const rows = deriveRows(template, data, settings, asOf);

  it('gives a resolved date only when the status says closed', () => {
    expect(rows.map((r) => r.resolved)).toEqual([created + 12 * HOUR, null, null]);
    expect(rows.map((r) => r.hours)).toEqual([12, null, null]);
  });

  it('scales, combines and maps values', () => {
    expect(rows.map((r) => r.replyHours)).toEqual([1.5, null, 0.5]);
    expect(rows.map((r) => r.variance)).toEqual([50, null, 0]);
    expect(rows.map((r) => r.state)).toEqual(['Done', 'Open', 'Open']);
  });

  it('classifies by keywords across its sources, tags included', () => {
    expect(rows.map((r) => r.topic)).toEqual(['Printing', 'Other', 'Printing']);
  });

  it('counts age in calendar days up to the end of the data, and sorts it into bands', () => {
    expect(rows.map((r) => r.ageDays)).toEqual([1, 1, 10]);
    expect(rows.map((r) => r.band)).toEqual(['0 to 7', '0 to 7', '8 to 14']);
  });

  it('labels email by domain, subdomains included', () => {
    expect(rows.map((r) => r.who)).toEqual(['Staff', 'Staff', 'Outside']);
  });

  it('finds how far the data runs', () => {
    expect(latestMoment(data, ['created', 'closed'])).toBe(created + 12 * HOUR);
    expect(latestMoment(data, ['nothing'])).toBeNull();
  });
});

describe('template cross-checks', () => {
  const base = {
    id: 'x', name: 'X', description: 'Cross-check test', version: 1,
    fields: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'amount', label: 'Amount', type: 'number' }],
    views: { monthly: { summary: 's', dateField: 'date', blocks: [] } },
  };
  const problems = (extra: object) => {
    const result = validateTemplate({ ...base, ...extra });
    return result.ok ? [] : result.problems;
  };

  it('catches a metric, filter or derived field that names something that does not exist', () => {
    expect(problems({ metrics: [{ kind: 'sum', key: 'total', label: 'Total', field: 'amout' }] })).toEqual([
      'metrics.total: "amout" is not a field in this template',
    ]);
    expect(problems({ metrics: [{ kind: 'count', key: 'n', label: 'N', where: { field: 'amount', op: 'gt', value: { setting: 'limit' } } }] })).toEqual([
      'metrics.n: "limit" is not a setting in this template',
    ]);
    expect(problems({ derived: [{ kind: 'scale', key: 'k', label: 'K', source: 'later' }, { kind: 'scale', key: 'later', label: 'L', source: 'amount' }] })).toEqual([
      'derived.k: "later" is not a field in this template',
    ]);
    expect(problems({ metrics: [{ kind: 'ratio', key: 'r', label: 'R', numerator: 'a', denominator: 'r' }] })).toEqual([
      'metrics.r: "a" is not a metric in this template',
      'metrics.r: "r" cannot be used inside a ratio; use plain metrics',
      'metrics.r: is worked out from itself',
    ]);
  });

  it('checks that each setting default fits its type', () => {
    expect(problems({ settings: [{ key: 'start', label: 'Start', type: 'month', default: 13 }, { key: 'rules', label: 'Rules', type: 'keywordRules', default: [{ label: 'A' }] }] })).toEqual([
      'settings.start.default: must be a month number from 1 to 12',
      'settings.rules.default: must be a list of rules, each with a label and keywords',
    ]);
  });

  it('checks bucket labels against edges', () => {
    expect(problems({ derived: [{ kind: 'bucket', key: 'b', label: 'B', source: 'amount', edges: [10, 5], labels: ['a', 'b'] }] })).toEqual([
      'derived.b: needs one more label than edges',
      'derived.b: edges must increase',
    ]);
  });
});
