import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { periodOf } from '../src/engine/periods';
import { validateTemplate, viewsOf } from '../src/templates/schema';

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../templates/department-budget.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

const text = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');

function read(name: string) {
  const table = parseCsvText(text(name));
  const mapping = autoMatch(template.fields, table.columns);
  return { mapping, data: applyMapping(template.fields, mapping, table) };
}

// Expected figures, worked out here from the raw CSV text with no app code.
interface Row { department: string; category: string; month: string; budget: number; actual: number }
const rows: Row[] = text('budget-sample.csv')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => {
    const [department, category, month, budget, actual] = line.split(',');
    return { department, category, month, budget: Number(budget), actual: actual === '' ? 0 : Number(actual) };
  });
const sum = (items: Row[], key: 'budget' | 'actual') => items.reduce((total, r) => total + r[key], 0);
const group = (items: Row[], by: 'category' | 'department') => {
  const map = new Map<string, Row[]>();
  for (const r of items) map.set(r[by], [...(map.get(r[by]) ?? []), r]);
  return map;
};

const year = rows.filter((r) => r.month >= '2026-07-01' && r.month <= '2027-06-01');
const budget = sum(year, 'budget');
const spent = sum(year, 'actual');
const quarter = rows.filter((r) => r.month >= '2026-10-01' && r.month <= '2026-12-01');
const november = rows.filter((r) => r.month === '2026-11-01');

const names = (items: Row[], by: 'category' | 'department') => [...group(items, by).keys()].sort();

describe('Department Budget template', () => {
  it('is valid and has all three views', () => {
    expect(validateTemplate(JSON.parse(readFileSync(new URL('../templates/department-budget.json', import.meta.url), 'utf8'))).ok).toBe(true);
    expect(viewsOf(template)).toEqual(['monthly', 'quarterly', 'annual']);
  });
});

describe('Department Budget on the dated sample', () => {
  const { mapping, data } = read('budget-sample.csv');
  const annual = createEngine({ template, viewKey: 'annual', data });
  const quarterly = createEngine({ template, viewKey: 'quarterly', data });
  const monthly = createEngine({ template, viewKey: 'monthly', data });

  it('matches all five columns', () => {
    for (const field of template.fields) expect(mapping[field.key], field.key).not.toBeNull();
  });

  it('has the made-up shape the report relies on', () => {
    expect(budget).toBeGreaterThan(0);
    expect(spent / budget).toBeGreaterThan(0.42);
    expect(spent / budget).toBeLessThan(0.47);
  });

  it('runs through the end of November 2026', () => {
    expect(annual.undated).toBe(false);
    expect(annual.asOf).toBe(Date.UTC(2026, 11, 1) - 1);
    expect(annual.period().label).toBe('2026–27');
  });

  it('gives the annual totals', () => {
    const p = annual.period();
    expect(annual.value('budget', p).value).toBe(budget);
    expect(annual.value('spent', p).value).toBe(spent);
    expect(annual.value('remaining', p).value).toBe(budget - spent);
    expect(annual.value('percentSpent', p).value).toBeCloseTo(spent / budget, 10);
    expect(annual.value('elapsed', p).value).toBeCloseTo(153 / 365, 10);
  });

  it('gives each category and department', () => {
    const p = annual.period();
    const categories = group(year, 'category');
    const byCategory = new Map(annual.breakdown('remaining', p, 'category').map((g) => [g.name, g.result.value]));
    expect([...byCategory.keys()].sort()).toEqual(names(year, 'category'));
    for (const [name, items] of categories) expect(byCategory.get(name)).toBe(sum(items, 'budget') - sum(items, 'actual'));

    const byDepartment = new Map(annual.breakdown('spent', p, 'department').map((g) => [g.name, g.result.value]));
    for (const [name, items] of group(year, 'department')) expect(byDepartment.get(name)).toBe(sum(items, 'actual'));
    const budgets = new Map(annual.breakdown('budget', p, 'department').map((g) => [g.name, g.result.value]));
    for (const [name, items] of group(year, 'department')) expect(budgets.get(name)).toBe(sum(items, 'budget'));
  });

  it('counts the budget lines over budget, one department at a time', () => {
    // "Supplies" appears in every department. A line is one department's category, so one
    // department's overspend is not hidden by another's underspend.
    const lines = new Map<string, Row[]>();
    for (const r of year) {
      const name = `${r.department} · ${r.category}`;
      lines.set(name, [...(lines.get(name) ?? []), r]);
    }
    const over = [...lines].filter(([, items]) => sum(items, 'actual') > sum(items, 'budget')).map(([name]) => name);
    expect(over.sort()).toEqual(['Facilities · Emergency repairs', 'Technology · Device repairs']);
    const p = annual.period();
    expect(annual.value('linesOver', p)).toEqual({ value: 2, rows: lines.size, hits: 2 });
    const flagged = annual.breakdown('remaining', p, 'line').filter((g) => (g.result.value ?? 0) < 0).map((g) => g.name);
    expect(flagged.sort()).toEqual(over);
  });

  it('gives the quarterly figures: the whole quarter budget, spending to the end of November', () => {
    const p = quarterly.period();
    expect(p.start).toBe(Date.UTC(2026, 9, 1));
    expect(quarterly.value('budget', p).value).toBe(sum(quarter, 'budget'));
    expect(quarterly.value('spent', p).value).toBe(sum(quarter, 'actual'));
    expect(quarterly.value('remaining', p).value).toBe(sum(quarter, 'budget') - sum(quarter, 'actual'));
    expect(quarterly.value('elapsed', p).value).toBeCloseTo((Date.UTC(2026, 11, 1) - p.start) / (p.end - p.start), 10);
  });

  it('gives the figures for November 2026', () => {
    const p = monthly.period();
    expect(p).toEqual(periodOf('month', Date.UTC(2026, 10, 15)));
    expect(monthly.value('budget', p).value).toBe(sum(november, 'budget'));
    expect(monthly.value('spent', p).value).toBe(sum(november, 'actual'));
    expect(monthly.value('percentSpent', p).value).toBeCloseTo(sum(november, 'actual') / sum(november, 'budget'), 10);
    expect(monthly.value('elapsed', p).value).toBe(1);
  });
});

describe('Department Budget on the snapshot with no dates', () => {
  const { mapping, data } = read('budget-snapshot-sample.csv');
  const loadedAt = Date.UTC(2026, 11, 2, 10);
  const engine = createEngine({ template, viewKey: 'annual', data, loadedAt });

  it('matches its columns and leaves month out', () => {
    expect(mapping.month ?? null).toBeNull();
    expect(mapping.category).not.toBeNull();
    expect(mapping.department).not.toBeNull();
  });

  it('is undated and totals the same as the dated file for 2026–27', () => {
    const p = engine.period();
    expect(engine.undated).toBe(true);
    expect(engine.hasField('month')).toBe(false);
    expect(p.label).toBe('2026–27');
    expect(engine.value('budget', p).value).toBe(budget);
    expect(engine.value('spent', p).value).toBe(spent);
    expect(engine.value('remaining', p).value).toBe(budget - spent);
  });
});
