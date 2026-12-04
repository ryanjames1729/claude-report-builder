import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRegistry } from '../src/templates/registry';
import { validateTemplate, viewsOf } from '../src/templates/schema';

const generic = JSON.parse(
  readFileSync(new URL('../templates/generic-spreadsheet.json', import.meta.url), 'utf8'),
);
const copy = () => structuredClone(generic);

function problemsOf(raw: unknown): string[] {
  const result = validateTemplate(raw);
  return result.ok ? [] : result.problems;
}

describe('validateTemplate', () => {
  it('accepts the bundled template and fills in defaults', () => {
    const result = validateTemplate(generic);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.template.fields[0].mergeKey).toBe(false);
    expect(result.template.completeMonths).toBe(false);
    expect(result.template.derived).toEqual([]);
    expect(result.template.metrics[0]).toMatchObject({ key: 'entries', format: 'number', decimals: 0, better: 'neither' });
    expect(viewsOf(result.template)).toEqual(['monthly', 'quarterly', 'annual']);
  });

  it('says which part is missing', () => {
    const t = copy();
    delete t.name;
    delete t.fields[0].label;
    const problems = problemsOf(t);
    expect(problems.some((p) => p.startsWith('name:'))).toBe(true);
    expect(problems.some((p) => p.startsWith('fields.0.label:'))).toBe(true);
  });

  it('rejects a view name it does not know', () => {
    const t = copy();
    t.views.weekly = t.views.monthly;
    expect(problemsOf(t).join(' ')).toContain('weekly');
  });

  it('needs at least one view', () => {
    const t = copy();
    t.views = {};
    expect(problemsOf(t)).toContain('views: at least one of monthly, quarterly or annual is needed');
  });

  it('rejects repeated field names', () => {
    const t = copy();
    t.fields.push({ key: 'date', label: 'Another date', type: 'date' });
    expect(problemsOf(t)).toContain('fields: "date" is used more than once across fields and derived fields');
  });

  it('lets several fields tell one row from another together, but not a field the user must match by hand', () => {
    const t = copy();
    t.fields.push({ key: 'person', label: 'Person', type: 'text', mergeKey: true });
    t.fields.push({ key: 'day', label: 'Day', type: 'date', mergeKey: true });
    expect(problemsOf(t)).toEqual([]);

    t.fields.push({ key: 'name', label: 'Name', type: 'text', mergeKey: true, matchByHand: true });
    t.fields.push({ key: 'who', label: 'Who', type: 'text', required: true, matchByHand: true });
    t.fields.push({ key: 'part', label: 'Part', type: 'text', share: true });
    const problems = problemsOf(t);
    expect(problems.some((p) => p.includes('a merge key cannot be left for the user to match'))).toBe(true);
    expect(problems.some((p) => p.includes('a required field cannot be left for the user to match'))).toBe(true);
    expect(problems.some((p) => p.includes('only a number field can be a share'))).toBe(true);
  });

  it('checks that a view points at a real date field', () => {
    const t = copy();
    t.views.monthly.dateField = 'closed';
    expect(problemsOf(t)).toContain('views.monthly.dateField: "closed" is not a field in this template');
  });

  it('accepts metrics, derived fields and filters from the vocabulary', () => {
    const t = copy();
    t.views = { monthly: { summary: 'm', dateField: 'date', blocks: [] } };
    t.settings = [
      { key: 'target', label: 'Resolve within', type: 'number', default: 24, unit: 'hours' },
      { key: 'topicRules', label: 'Topic rules', type: 'keywordRules', default: [] },
    ];
    t.fields.push({ key: 'closed', label: 'Closed', type: 'datetime' });
    t.derived = [
      { kind: 'duration', key: 'hoursToClose', label: 'Hours to close', from: 'date', to: 'closed', unit: 'hours' },
      { kind: 'keywordClass', key: 'topic', label: 'Topic', sources: ['category'], rulesSetting: 'topicRules' },
    ];
    t.metrics = [
      { kind: 'count', key: 'opened', label: 'Opened' },
      { kind: 'median', key: 'medianHours', label: 'Median hours', field: 'hoursToClose', decimals: 1, better: 'down' },
      {
        kind: 'share',
        key: 'withinTarget',
        label: 'Closed within target',
        dateField: 'closed',
        of: { field: 'hoursToClose', op: 'lte', value: { setting: 'target' } },
        where: { all: [{ field: 'closed', op: 'notEmpty' }, { not: { field: 'category', op: 'in', value: ['Spam'] } }] },
        format: 'percent',
      },
      { kind: 'pointInTime', key: 'openAtEnd', label: 'Open at period end', startField: 'date', endField: 'closed' },
    ];
    expect(problemsOf(t)).toEqual([]);
  });

  it('rejects a metric kind it does not know', () => {
    const t = copy();
    t.metrics = [{ kind: 'guess', key: 'x', label: 'X' }];
    expect(problemsOf(t).length).toBeGreaterThan(0);
  });
});

describe('buildRegistry', () => {
  it('lists valid templates and reports the rest with their file name', () => {
    const broken = copy();
    delete broken.description;
    const registry = buildRegistry({
      '../../templates/generic-spreadsheet.json': generic,
      '../../templates/broken.json': broken,
    });
    expect(registry.templates.map((t) => t.id)).toEqual(['any-spreadsheet']);
    expect(registry.rejected).toHaveLength(1);
    expect(registry.rejected[0].file).toBe('broken.json');
    expect(registry.rejected[0].problems[0]).toMatch(/^description:/);
  });

  it('refuses two templates with the same id', () => {
    const registry = buildRegistry({ 'a/one.json': generic, 'a/two.json': copy() });
    expect(registry.templates).toHaveLength(1);
    expect(registry.rejected[0]).toEqual({
      file: 'two.json',
      problems: ['id: "any-spreadsheet" is already used by one.json'],
    });
  });
});
