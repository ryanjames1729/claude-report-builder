import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { validateTemplate } from '../src/templates/schema';

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../templates/division-attendance.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

describe('Division Attendance template', () => {
  it('is valid and keeps nothing on the computer unless the user chooses', () => {
    expect(validateTemplate(JSON.parse(readFileSync(new URL('../templates/division-attendance.json', import.meta.url), 'utf8'))).ok).toBe(true);
    expect(template.defaultRetention).toBe('session');
    expect(template.views.monthly && template.views.quarterly && template.views.annual).toBeTruthy();
  });
});

describe('Division Attendance on a small hand-made set', () => {
  // Five school days, Monday 2 to Friday 6 November 2026. Six students, three in each division.
  // P present, A absent, E excused, T tardy. One mark per day, Monday first.
  const days = [2, 3, 4, 5, 6].map((d) => Date.UTC(2026, 10, d));
  const names = { P: 'Present', A: 'Absent', E: 'Excused', T: 'Tardy' } as const;
  const roster: [string, string, string, string][] = [
    // student, division, grade, marks
    ['L1', 'Lower School', '2', 'PPPPP'],
    ['L2', 'Lower School', '2', 'APTPP'],
    ['L3', 'Lower School', '3', 'PEPPA'],
    ['U1', 'Upper School', '9', 'AAPTP'],
    ['U2', 'Upper School', '9', 'PPPPP'],
    ['U3', 'Upper School', '10', 'APPAA'],
  ];
  const data = {
    fieldKeys: ['date', 'division', 'status', 'student', 'grade'],
    rows: roster.flatMap(([student, division, grade, marks]) =>
      [...marks].map((mark, i) => [days[i], division, names[mark as keyof typeof names], student, grade]),
    ),
  };
  const engine = createEngine({ template, viewKey: 'monthly', data });
  const november = engine.period();

  it('gives the attendance rate for each division', () => {
    // Lower School: 15 records, 3 absences (L2 Mon, L3 Tue, L3 Fri). 12 of 15 = 0.8.
    // Upper School: 15 records, 5 absences (U1 Mon and Tue, U3 Mon, Thu, Fri). 10 of 15.
    const byDivision = Object.fromEntries(engine.breakdown('attendanceRate', november, 'division').map((g) => [g.name, g.result.value]));
    expect(byDivision['Lower School']).toBeCloseTo(0.8, 10);
    expect(byDivision['Upper School']).toBeCloseTo(10 / 15, 10);
    // Whole school: 30 records, 8 absences, so 22 of 30. Tardies count as attending.
    expect(engine.value('records', november).value).toBe(30);
    expect(engine.value('absences', november).value).toBe(8);
    expect(engine.value('tardies', november).value).toBe(2);
    expect(engine.value('attendanceRate', november).value).toBeCloseTo(22 / 30, 10);
  });

  it('counts absences and tardies by grade', () => {
    // Grade 2: 10 records, 1 absence (L2 Mon), 1 tardy (L2 Wed).
    // Grade 3: 5 records, 2 absences (L3 Tue, Fri), 0 tardies.
    // Grade 9: 10 records, 2 absences (U1 Mon, Tue), 1 tardy (U1 Thu).
    // Grade 10: 5 records, 3 absences (U3 Mon, Thu, Fri), 0 tardies.
    const pairs = (metric: string) => Object.fromEntries(engine.breakdown(metric, november, 'grade').map((g) => [g.name, g.result.value]));
    expect(pairs('absences')).toEqual({ '2': 1, '3': 2, '9': 2, '10': 3 });
    const tardies = pairs('tardies');
    expect(tardies['2']).toBe(1);
    expect(tardies['9']).toBe(1);
    expect(tardies['3'] ?? 0).toBe(0);
    expect(tardies['10'] ?? 0).toBe(0);
  });

  it('breaks the absence rate down by day of the week, in the fixed order', () => {
    // Six records a day. Absences: Mon 3 (L2, U1, U3), Tue 2 (L3, U1), Wed 0, Thu 1 (U3), Fri 2 (L3, U3).
    const order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const groups = engine.breakdown('absenceRate', november, 'weekday', { groups: order });
    expect(groups.map((g) => g.name)).toEqual(order);
    const expected = [3 / 6, 2 / 6, 0, 1 / 6, 2 / 6];
    groups.forEach((g, i) => expect(g.result.value).toBeCloseTo(expected[i], 10));
  });

  it('counts chronically absent students at the default and at a changed threshold', () => {
    // Each student has 5 days. Absence shares: L1 0, L2 0.2, L3 0.4, U1 0.4, U2 0, U3 0.6.
    // At the default 10%: L2, L3, U1 and U3 are over, so 4 of 6 students.
    expect(engine.value('chronicStudents', november)).toMatchObject({ value: 4, rows: 6 });
    expect(engine.value('students', november).value).toBe(6);
    // At 30%: L3, U1 and U3, so 3. At 50%: only U3, so 1.
    const at = (chronicThreshold: number) =>
      createEngine({ template, viewKey: 'monthly', data, settings: { chronicThreshold } }).value('chronicStudents', november).value;
    expect(at(30)).toBe(3);
    expect(at(50)).toBe(1);
  });

  it('can count a changed list of absent statuses', () => {
    // Without "Excused" in the list, L3's Tuesday no longer counts: 7 absences, not 8.
    const stricter = createEngine({ template, viewKey: 'monthly', data, settings: { absentStatuses: ['Absent'] } });
    expect(stricter.value('absences', november).value).toBe(7);
  });
});

describe('Division Attendance on the sample export', () => {
  const table = parseCsvText(readFileSync(new URL('../samples/attendance-sample.csv', import.meta.url), 'utf8'));
  const mapping = autoMatch(template.fields, table.columns);
  const data = applyMapping(template.fields, mapping, table);

  // The expected figures come from the CSV text with a few lines of plain code: no app code.
  const text = readFileSync(new URL('../samples/attendance-sample.csv', import.meta.url), 'utf8').trim().split('\n');
  const records = text.slice(1).map((line) => {
    const [date, student, , division, status] = line.split(',');
    return { date, student, division, status };
  });
  const absent = (status: string) => status === 'Absent' || status === 'Excused';
  function expected(from: string, before: string) {
    const rows = records.filter((r) => r.date >= from && r.date < before);
    const absences = rows.filter((r) => absent(r.status)).length;
    const divisions: Record<string, { n: number; away: number }> = {};
    const students: Record<string, { n: number; away: number }> = {};
    for (const r of rows) {
      for (const [bucket, key] of [[divisions, r.division], [students, r.student]] as const) {
        bucket[key] ??= { n: 0, away: 0 };
        bucket[key].n += 1;
        if (absent(r.status)) bucket[key].away += 1;
      }
    }
    return {
      records: rows.length,
      absences,
      tardies: rows.filter((r) => r.status === 'Tardy').length,
      rate: (rows.length - absences) / rows.length,
      divisionRates: Object.fromEntries(Object.entries(divisions).map(([k, v]) => [k, (v.n - v.away) / v.n])),
      chronic: Object.values(students).filter((s) => s.away * 10 >= s.n).length,
    };
  }

  it('matches all six columns', () => {
    expect(table.columns).toHaveLength(6);
    for (const field of template.fields) expect(mapping[field.key], field.key).not.toBeNull();
    expect([...data.fieldKeys].sort()).toEqual(template.fields.map((f) => f.key).sort());
  });

  // The year starts in July, so the quarter holding November runs October to December, and the year runs July to June.
  const cases = [
    { view: 'monthly', from: '2026-11-01', before: '2026-12-01' },
    { view: 'quarterly', from: '2026-10-01', before: '2027-01-01' },
    { view: 'annual', from: '2026-07-01', before: '2027-07-01' },
  ] as const;

  for (const { view, from, before } of cases) {
    it(`agrees with the CSV in the ${view} view`, () => {
      const engine = createEngine({ template, viewKey: view, data });
      const period = engine.period();
      const want = expected(from, before);
      expect(want.records).toBeGreaterThan(1000);
      expect(engine.value('records', period).value).toBe(want.records);
      expect(engine.value('absences', period).value).toBe(want.absences);
      expect(engine.value('tardies', period).value).toBe(want.tardies);
      expect(engine.value('attendanceRate', period).value).toBeCloseTo(want.rate, 10);
      for (const group of engine.breakdown('attendanceRate', period, 'division')) {
        expect(group.result.value).toBeCloseTo(want.divisionRates[group.name], 10);
      }
      expect(engine.breakdown('attendanceRate', period, 'division')).toHaveLength(3);
      expect(engine.value('chronicStudents', period).value).toBe(want.chronic);
    });
  }

  it('has an attendance rate near 95 percent and some chronically absent students', () => {
    const all = expected('2026-01-01', '2027-01-01');
    expect(all.rate).toBeGreaterThan(0.94);
    expect(all.rate).toBeLessThan(0.96);
    expect(all.chronic).toBeGreaterThanOrEqual(8);
    expect(all.chronic).toBeLessThanOrEqual(12);
  });
});

describe('Division Attendance without a student column', () => {
  it('knows the field is missing', () => {
    const rows = [[Date.UTC(2026, 10, 2), 'Lower School', 'Present'], [Date.UTC(2026, 10, 2), 'Lower School', 'Absent']];
    const without = createEngine({ template, viewKey: 'monthly', data: { fieldKeys: ['date', 'division', 'status'], rows } });
    expect(without.hasField('student')).toBe(false);
    expect(without.hasField('division')).toBe(true);
    expect(without.value('attendanceRate', without.period()).value).toBe(0.5);
  });
});
