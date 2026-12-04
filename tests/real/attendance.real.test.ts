import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { largestSheet, parseXlsx, type ParsedTable } from '../../src/data/parse';
import { createEngine } from '../../src/engine/evaluate';
import { periodOf } from '../../src/engine/periods';
import { reads, recognise } from '../../src/templates/family';
import { validateTemplate, type Template } from '../../src/templates/schema';
import { expectedFigures } from './expected';

// Expected figures from the real exports are kept out of the repository. See ./expected.ts.
const fig = expectedFigures('attendance');

/**
 * The real attendance exports, with names already removed or replaced by the school. They never live
 * in the repo: point REPORT_BUILDER_REAL_DATA at a folder that holds them. Skipped otherwise.
 *
 * Expected figures are counted here from the workbook's own cells, apart from the engine.
 */
const dir = process.env.REPORT_BUILDER_REAL_DATA;
const files = dir && existsSync(dir) ? readdirSync(dir) : [];
const summaryFile = files.find((f) => f.endsWith('.xlsx') && /orah/i.test(f));
const absencesFile = files.find((f) => f.endsWith('.xlsx') && /mycds|blackbaud/i.test(f));
const dailyFile = files.find((f) => f.endsWith('.xlsx') && /daily/i.test(f));

function load(name: string): Template {
  const checked = validateTemplate(JSON.parse(readFileSync(new URL(`../../templates/${name}.json`, import.meta.url), 'utf8')));
  if (!checked.ok) throw new Error(checked.problems.join('; '));
  return checked.template;
}

/** The file's largest sheet. With no file (the suite is then skipped) an empty table, so the suite can still be set up. */
async function table(file: string | undefined): Promise<ParsedTable> {
  if (!file) return { columns: [], rows: [] };
  const sheets = await parseXlsx(new Blob([readFileSync(join(dir!, file))]));
  return sheets[largestSheet(sheets)];
}

describe.skipIf(!summaryFile)('real per-student attendance summary', async () => {
  const template = load('attendance-summary');
  const sheet = await table(summaryFile);
  const mapping = autoMatch(template.fields, sheet.columns);
  const data = applyMapping(template.fields, mapping, sheet);
  const engine = createEngine({ template, viewKey: 'monthly', data, loadedAt: Date.UTC(2026, 11, 3, 9) });
  const period = engine.period();
  const value = (key: string) => engine.value(key, period).value;

  const column = (name: string) => sheet.columns.indexOf(name);
  const total = (name: string) => sheet.rows.reduce((sum, row) => sum + (typeof row[column(name)] === 'number' ? (row[column(name)] as number) : 0), 0);

  it('matches every count column without being told', () => {
    for (const field of template.fields.filter((f) => f.type === 'number')) expect(mapping[field.key], field.key).not.toBeNull();
    expect(mapping.student ?? null).toBeNull();
    for (const [key, issue] of Object.entries(data.issues)) expect(issue.unreadable, key).toBe(0);
  });

  it('adds up to the totals in the file', () => {
    expect(sheet.rows).toHaveLength(fig(0));
    expect(value('students')).toBe(fig(1));
    const attended = total('Present Days') + total('Unexcused Tardy Days') + total('Excused Tardy Days');
    const absent = total('Unexcused Absence Days') + total('Excused Absence Days');
    expect([total('Present Days'), absent, attended]).toEqual(fig(2));
    expect(value('attendedTotal')).toBe(attended);
    expect(value('absentTotal')).toBe(absent);
    expect(value('unexcusedTotal')).toBe(fig(3));
    expect(value('excusedTotal')).toBe(fig(4));
    expect(value('tardyTotal')).toBe(fig(5));
    expect(value('daysTotal')).toBe(fig(6));
    expect(value('dailyRate')).toBeCloseTo(fig(7), 12);
    expect(value('classesMissed')).toBe(fig(8));
    expect(value('noAbsence')).toBe(fig(9));
  });

  it("agrees with the export's own daily rate for every student", () => {
    const at = column('Daily Attendance Rate (%)');
    engine.rows.forEach((row, i) => {
      expect(Math.floor((row.attendedPercent as number) + 1e-9), `row ${i + 2}`).toBe(sheet.rows[i][at]);
    });
  });
});

describe.skipIf(!absencesFile)('real list of absences and tardies', async () => {
  const template = load('division-attendance');
  const sheet = await table(absencesFile);
  const mapping = autoMatch(template.fields, sheet.columns);
  const data = applyMapping(template.fields, mapping, sheet);
  const engine = createEngine({ template, viewKey: 'monthly', data });
  const period = engine.period();
  const value = (key: string) => engine.value(key, period).value;

  const cell = (row: ParsedTable['rows'][number], name: string) => String(row[sheet.columns.indexOf(name)] ?? '');
  const marks = sheet.rows.map((row) => ({
    student: `${cell(row, 'Last Name')}|${cell(row, 'First Name')}|${cell(row, 'Grade Level')}`,
    grade: cell(row, 'Grade Level'),
    day: cell(row, 'Date'),
    category: cell(row, 'Excuse Category'),
  }));
  const days = (items: typeof marks) => new Set(items.map((m) => `${m.student}|${m.day}`)).size;
  const absent = marks.filter((m) => m.category.startsWith('Absent'));

  it('matches every column it uses, reads every date, and leaves the comments behind', () => {
    for (const field of template.fields) expect(mapping[field.key], field.key).not.toBeNull();
    expect(data.fieldKeys).not.toContain('comment');
    expect(data.rows[0]).toHaveLength(fig(10));
    expect(data.issues.date.unreadable).toBe(0);
    expect(sheet.rows).toHaveLength(fig(11));
  });

  it('covers three school days', () => {
    expect(engine.asOf).toBe(fig(12));
    expect(period.label).toBe(fig(13));
    // The file runs from 30 November to 2 December, so the quarter holds all of it.
    const quarter = createEngine({ template, viewKey: 'quarterly', data });
    expect(quarter.value('schoolDays', quarter.period()).value).toBe(fig(14));
    expect(quarter.value('classesMissed', quarter.period()).value).toBe(fig(15));
    expect(quarter.value('absentDays', quarter.period()).value).toBe(days(absent));
    expect(quarter.value('tardyDays', quarter.period()).value).toBe(days(marks.filter((m) => m.category === 'Tardy')));
    expect(quarter.value('studentsAbsent', quarter.period()).value).toBe(new Set(absent.map((m) => m.student)).size);
    expect(quarter.value('unexcusedDays', quarter.period()).value).toBe(days(absent.filter((m) => m.category === 'Absent Unexcused')));
  });

  it('counts each month, division and grade as the file has them', () => {
    const december = marks.filter((m) => m.day.startsWith('12/'));
    expect(value('absentDays')).toBe(days(december.filter((m) => m.category.startsWith('Absent'))));
    const quarter = createEngine({ template, viewKey: 'quarterly', data });
    const p = quarter.period();
    const grades = new Map(quarter.breakdown('absentDays', p, 'gradeLevel').map((g) => [g.name, g.result.value]));
    for (const grade of new Set(absent.map((m) => m.grade))) expect(grades.get(grade), grade).toBe(days(absent.filter((m) => m.grade === grade)));
    const divisions = quarter.breakdown('absentDays', p, 'division');
    expect(divisions.reduce((sum, g) => sum + (g.result.value ?? 0), 0)).toBe(days(absent));
    expect(divisions.map((g) => g.name).sort()).toEqual(['Lower School', 'Middle School', 'Upper School']);
  });

  it('gives a rate once enrolment is typed in', () => {
    // Made-up enrolment: the point is the sum, not the school's real numbers.
    const enrollment = [
      { label: 'Lower School', value: 200 },
      { label: 'Middle School', value: 150 },
      { label: 'Upper School', value: 250 },
    ];
    const quarter = createEngine({ template, viewKey: 'quarterly', data, settings: { enrollment } });
    expect(quarter.value('attendanceRate', quarter.period()).value).toBeCloseTo(1 - days(absent) / (600 * 3), 12);
  });
});

describe.skipIf(!dailyFile)('real daily attendance records', async () => {
  const template = load('daily-attendance');
  const sheet = await table(dailyFile);
  const mapping = autoMatch(template.fields, sheet.columns);
  const data = applyMapping(template.fields, mapping, sheet);
  const monthly = createEngine({ template, viewKey: 'monthly', data });
  const quarterly = createEngine({ template, viewKey: 'quarterly', data });

  const at = (name: string) => sheet.columns.indexOf(name);
  const records = sheet.rows.map((row) => ({
    id: String(row[at('Student SIS ID')]),
    day: row[at('Date')] as Date,
    code: String(row[at('Daily Attendance Code')]),
  }));
  const absent = (r: (typeof records)[number]) => r.code === 'Absent' || r.code === 'Excused Absent';
  function counted(items: typeof records) {
    const own = new Map<string, { days: number; absent: number }>();
    for (const r of items) {
      const entry = own.get(r.id) ?? { days: 0, absent: 0 };
      entry.days += 1;
      if (absent(r)) entry.absent += 1;
      own.set(r.id, entry);
    }
    return {
      studentDays: items.length,
      absentDays: items.filter(absent).length,
      unexcusedDays: items.filter((r) => r.code === 'Absent').length,
      excusedDays: items.filter((r) => r.code === 'Excused Absent').length,
      lateDays: items.filter((r) => r.code === 'Late').length,
      students: own.size,
      noAbsence: [...own.values()].filter((s) => s.absent === 0).length,
      schoolDays: new Set(items.map((r) => r.day.getTime())).size,
      chronicStudents: [...own.values()].filter((s) => s.absent / s.days >= 0.1).length,
    };
  }
  const KEYS = ['studentDays', 'absentDays', 'unexcusedDays', 'excusedDays', 'lateDays', 'students', 'noAbsence', 'schoolDays', 'chronicStudents'] as const;

  it('matches its columns without being told, and takes neither names nor reason codes', () => {
    expect(data.fieldKeys).toEqual(['date', 'code', 'studentId', 'reason']);
    for (const [key, issue] of Object.entries(data.issues)) expect(issue.unreadable, key).toBe(0);
    expect(sheet.rows).toHaveLength(fig(16));
  });

  it('adds up to the whole file over the quarter', () => {
    const expected = counted(records);
    expect([expected.studentDays, expected.absentDays, expected.lateDays, expected.students, expected.schoolDays]).toEqual(fig(17));
    const p = quarterly.period();
    expect(p.label).toBe(fig(18));
    for (const key of KEYS) expect(quarterly.value(key, p).value, key).toBe(expected[key]);
    expect(quarterly.value('attendanceRate', p).value).toBeCloseTo(fig(19), 12);
  });

  it('splits November from December', () => {
    for (const month of [10, 11]) {
      const expected = counted(records.filter((r) => r.day.getUTCMonth() === month));
      const p = periodOf('month', Date.UTC(2026, month, 2));
      for (const key of KEYS) {
        // Three school days in December are too few to call anyone chronically absent.
        const want = key === 'chronicStudents' && expected.schoolDays < 10 ? null : expected[key];
        expect(monthly.value(key, p).value, `${key} in month ${month + 1}`).toBe(want);
      }
    }
  });

  it('gives each day of the week and each reason', () => {
    const p = quarterly.period();
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const rates = new Map(quarterly.breakdown('attendanceRate', p, 'weekday').map((g) => [g.name, g.result.value]));
    for (let weekday = 1; weekday <= 5; weekday++) {
      const own = records.filter((r) => r.day.getUTCDay() === weekday);
      expect(rates.get(names[weekday]), names[weekday]).toBeCloseTo(1 - own.filter(absent).length / own.length, 12);
    }
    const reasons = quarterly.breakdown('withReason', p, 'reason');
    expect(reasons.reduce((sum, g) => sum + (g.result.value ?? 0), 0)).toBe(fig(20));
  });
});

describe.skipIf(!summaryFile || !absencesFile || !dailyFile)('real attendance exports are told apart by their columns', async () => {
  const family = [load('daily-attendance'), load('division-attendance'), load('attendance-summary')];
  const cases = [
    { name: 'daily records', sheet: await table(dailyFile), id: 'daily-attendance' },
    { name: 'list of absences', sheet: await table(absencesFile), id: 'division-attendance' },
    { name: 'per-student summary', sheet: await table(summaryFile), id: 'attendance-summary' },
  ];

  for (const { name, sheet, id } of cases) {
    it(`the ${name} file is read by one report type only, whichever was chosen before`, () => {
      expect(family.filter((member) => reads(member, sheet.columns)).map((t) => t.id)).toEqual([id]);
      for (const current of [undefined, ...family]) expect(recognise(family, sheet.columns, current)?.id).toBe(id);
    });
  }
});
