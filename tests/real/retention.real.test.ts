import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { largestSheet, parseXlsx, type ParsedSheet } from '../../src/data/parse';
import { createEngine } from '../../src/engine/evaluate';
import { reads } from '../../src/templates/family';
import { validateTemplate } from '../../src/templates/schema';

/**
 * A real retention workbook: a watch list on one sheet, and the school's own sums of it on
 * another. It never lives in the repo: point REPORT_BUILDER_REAL_DATA at a folder that holds it.
 * Skipped otherwise. Every expected figure is read here from the workbook's own summary cells,
 * so no figure of the school's is written in this file.
 */
const dir = process.env.REPORT_BUILDER_REAL_DATA;
const file = (dir && existsSync(dir) ? readdirSync(dir) : []).find((f) => f.endsWith('.xlsx') && /retention/i.test(f));

const checked = validateTemplate(JSON.parse(readFileSync(new URL('../../templates/retention.json', import.meta.url), 'utf8')));
if (!checked.ok) throw new Error(checked.problems.join('; '));
const template = checked.template;

describe.skipIf(!file)('real retention workbook', async () => {
  const sheets: ParsedSheet[] = file ? await parseXlsx(new Blob([readFileSync(join(dir!, file))])) : [];
  const fits = sheets.filter((sheet) => sheet.rows.length > 0 && reads(template, sheet.columns));
  const list = fits[0] ?? { name: '', columns: [], rows: [] };
  const data = applyMapping(template.fields, autoMatch(template.fields, list.columns), list);

  // The school's own summary: a row of sums per grade, then its enrolment arithmetic below.
  const summary = sheets.find((sheet) => sheet.rows.some((row) => row[0] === 'Projected Attrition')) ?? { name: '', columns: [], rows: [] };
  const row = (label: RegExp) => summary.rows.find((r) => typeof r[0] === 'string' && label.test(r[0].trim())) ?? [];
  const cell = (label: RegExp, column: string) => Number(row(label)[summary.columns.indexOf(column)]);
  const pool = Number(row(/^Enrollment less Seniors$/)[1]);
  const needed = Number(row(/^Number of New Students Needed/)[1]);
  const target = Number(String(row(/^Number of New Students Needed/)[0]).match(/(\d+)\s*$/)?.[1]);

  const engine = createEngine({ template, viewKey: 'annual', data, settings: { enrolled: pool, graduating: 0, target } });
  const period = engine.period();
  const value = (key: string) => engine.value(key, period).value;

  it('is read from the one sheet that holds the list, which is not the largest', () => {
    expect(fits).toHaveLength(1);
    expect(sheets[largestSheet(sheets)].name).not.toBe(list.name);
    for (const issue of Object.values(data.issues)) expect(issue.unreadable).toBe(0);
  });

  it('takes no name from the file', () => {
    const first = list.columns.indexOf('First');
    const last = list.columns.indexOf('Last');
    expect(first).toBeGreaterThan(-1);
    const stored = JSON.stringify(data.rows);
    for (const r of list.rows) {
      // A last name can also be a word in a note, so only whole first-and-last pairs are looked for.
      expect(stored).not.toContain(`${r[first]} ${r[last]}`);
    }
    expect(data.fieldKeys).not.toContain('First');
  });

  it('agrees with the workbook on the whole list', () => {
    expect(value('onList')).toBe(cell(/^Total Possible$/, 'All School'));
    expect(value('projectedLeave')).toBeCloseTo(cell(/^Projected Attrition$/, 'All School'), 9);
    expect(value('projectedStay')).toBeCloseTo(cell(/^Projected Return$/, 'All School'), 9);
  });

  it('agrees with the workbook on the rate, the returning students and the new students needed', () => {
    expect(value('pool')).toBe(pool);
    expect(value('rate')).toBeCloseTo(cell(/^Projected Attrition$/, 'Attrition Rate'), 9);
    expect(value('returning')).toBeCloseTo(Number(row(/^Returning Students$/)[1]), 9);
    expect(value('needed')).toBeCloseTo(needed, 9);
  });

  it('agrees with the workbook grade by grade', () => {
    const byGrade = new Map(engine.breakdown('projectedLeave', period, 'grade').map((g) => [g.name, g.result.value ?? 0]));
    // The summary heads its columns JK, K, 1 to 12, and a letter before the number for a programme's own grades.
    const gradeFor = (heading: string): string | undefined => {
      if (heading === 'JK') return 'Junior Kindergarten';
      if (heading === 'K') return 'Kindergarten';
      if (/^\d+$/.test(heading)) return `Grade ${heading}`;
      const own = heading.match(/^([A-Z])(\d+)$/);
      return own ? [...byGrade.keys()].find((name) => name.startsWith(own[1]) && name.endsWith(` Grade ${own[2]}`)) ?? `(none ${heading})` : undefined;
    };
    let compared = 0;
    summary.columns.forEach((heading, at) => {
      const grade = gradeFor(String(heading).trim());
      if (!grade) return;
      compared += 1;
      expect(byGrade.get(grade) ?? 0, grade).toBeCloseTo(Number(row(/^Projected Attrition$/)[at]), 9);
    });
    expect(compared).toBeGreaterThan(12);
    // Nothing on the list sits in a grade the summary has no column for.
    expect([...byGrade.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(cell(/^Projected Attrition$/, 'All School'), 9);
  });

  it('agrees with the workbook division by division, going by grade', () => {
    // The summary adds its grade columns into a total per division. The list's own Division
    // column disagrees with the grade on a few rows, which is why the report has both tables.
    const byGradeDivision = new Map(engine.breakdown('projectedLeave', period, 'gradeDivision').map((g) => [g.name, g.result.value ?? 0]));
    const typed = new Map(engine.breakdown('projectedLeave', period, 'division').map((g) => [g.name, g.result.value ?? 0]));
    let compared = 0;
    let differing = 0;
    summary.columns.forEach((heading, at) => {
      const division = String(heading).trim().match(/^(\S+) Total$/)?.[1];
      if (!division) return;
      compared += 1;
      const expected = Number(row(/^Projected Attrition$/)[at]);
      expect(byGradeDivision.get(division) ?? 0, division).toBeCloseTo(expected, 9);
      if (Math.abs((typed.get(division) ?? 0) - expected) > 1e-9) differing += 1;
    });
    expect(compared).toBeGreaterThan(2);
    expect([...byGradeDivision.keys()].sort()).toEqual([...typed.keys()].sort());
    // The table as typed does differ, and the report says for how many students.
    expect(differing).toBeGreaterThan(0);
    expect(value('offGrade')).toBeGreaterThan(0);
  });
});
