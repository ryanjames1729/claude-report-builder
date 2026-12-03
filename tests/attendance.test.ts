import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { fillText } from '../src/engine/facts';
import { periodOf } from '../src/engine/periods';
import { standfirsts, validateTemplate, viewLabel, viewsOf, type Template } from '../src/templates/schema';

function load(name: string): Template {
  const checked = validateTemplate(JSON.parse(readFileSync(new URL(`../templates/${name}.json`, import.meta.url), 'utf8')));
  if (!checked.ok) throw new Error(`${name}: ${checked.problems.join('; ')}`);
  return checked.template;
}
const absences = load('division-attendance');
const summary = load('attendance-summary');

const sampleText = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');
function read(template: Template, csv: string) {
  const table = parseCsvText(csv);
  const mapping = autoMatch(template.fields, table.columns);
  return { table, mapping, data: applyMapping(template.fields, mapping, table) };
}

const ABSENCE_HEADER = 'Last Name,First Name,Nick Name,Grad Year,Grade Level,Date,Excuse Category,Excuse,Comment';
const november = periodOf('month', Date.UTC(2026, 10, 10));

describe('the attendance templates', () => {
  it('are valid', () => {
    expect(viewsOf(absences)).toEqual(['monthly', 'quarterly', 'annual']);
    // A summary has no dates, so it has one view, named for what it is.
    expect(viewsOf(summary)).toEqual(['monthly']);
    expect(viewLabel(summary, 'monthly')).toBe('Whole file');
    expect(summary.views.monthly!.dateField).toBeUndefined();
  });

  it('hold student data for the session unless the user chooses otherwise', () => {
    expect(absences.defaultRetention).toBe('session');
    expect(summary.defaultRetention).toBe('session');
  });
});

describe('Division Attendance on a list of absences counted by hand', () => {
  // Eight rows, four school days (Monday 2 to Thursday 5 November 2026), four students.
  // Two students share a name and are told apart by grade.
  const csv = [
    ABSENCE_HEADER,
    'Stone,Ada,,2028,Grade 11,11/02/2026,Absent Excused,Illness,a private note',
    'Stone,Ada,,2028,Grade 11,11/02/2026,Absent Excused,Illness,a private note',
    'Stone,Ada,,2028,Grade 11,11/03/2026,Absent Unexcused,Absent,',
    'Stone,Ada,,2028,Grade 11,11/03/2026,Tardy,Tardy,',
    'Reed,Ben,,2031,Grade 8,11/02/2026,Tardy,Tardy,',
    "Reed,Ben,,2031,Grade 8,11/04/2026,Absent Excused,Doctor's Appt,",
    'Stone,Ada,,2037,Grade 2,11/04/2026,Absent Excused,Illness,',
    'Vale,Cy,,2039,Kindergarten,11/05/2026,Tardy,Ex-Tardy,',
  ].join('\n');
  const { mapping, data } = read(absences, csv);
  const engine = createEngine({ template: absences, viewKey: 'monthly', data });
  const enrolled = [
    { label: 'Upper School', value: 10 },
    { label: 'Middle School', value: 5 },
    { label: 'Lower School', value: 20 },
  ];
  const withEnrollment = createEngine({ template: absences, viewKey: 'monthly', data, settings: { enrollment: enrolled } });
  const value = (key: string) => engine.value(key, november).value;
  const byGroup = (e: typeof engine, key: string, by: string) => new Map(e.breakdown(key, november, by).map((g) => [g.name, g.result.value]));

  it('matches the export columns and leaves the comment behind', () => {
    for (const field of absences.fields) expect(mapping[field.key], field.key).not.toBeNull();
    expect(data.fieldKeys).toEqual(['date', 'gradeLevel', 'category', 'lastName', 'firstName', 'excuse']);
    expect(JSON.stringify(data.rows)).not.toContain('private note');
    for (const issue of Object.values(data.issues)) expect(issue.unreadable).toBe(0);
  });

  it('counts a day absent once however many classes were missed', () => {
    expect(value('absentDays')).toBe(4);
    expect(value('unexcusedDays')).toBe(1);
    expect(value('classesMissed')).toBe(5);
    expect(value('tardyDays')).toBe(3);
    expect(value('studentsAbsent')).toBe(3);
    expect(value('schoolDays')).toBe(4);
  });

  it('sorts grades into divisions and keeps same-named students apart', () => {
    expect(byGroup(engine, 'absentDays', 'division')).toEqual(new Map([['Upper School', 2], ['Lower School', 1], ['Middle School', 1]]));
    expect(byGroup(engine, 'studentsAbsent', 'gradeLevel')).toEqual(new Map([['Grade 11', 1], ['Grade 2', 1], ['Grade 8', 1]]));
    // A grade with tardies only still has its row in the tardy count.
    expect(byGroup(engine, 'tardyDays', 'gradeLevel').get('Kindergarten')).toBe(1);
    expect(byGroup(engine, 'absentDays', 'weekday')).toEqual(new Map([['Wednesday', 2], ['Monday', 1], ['Tuesday', 1]]));
  });

  it('does not call anyone chronically absent on four school days', () => {
    // One absence is a quarter of four days. That says nothing about a pattern, so there is no count.
    expect(engine.value('chronicStudents', november).value).toBeNull();
    expect(engine.value('absenceShare', november, { field: 'studentKey', op: 'eq', value: 'Stone · Ada · Grade 11' }).value).toBe(0.5);
  });

  it('measures each student against every school day once there are ten', () => {
    // Ten school days. Ben is tardy on every one, Ada misses one day (10%), Cy misses two, Dee is late once.
    const days = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13'];
    const longer = read(
      absences,
      [
        ABSENCE_HEADER,
        ...days.map((day) => `Reed,Ben,,2031,Grade 8,11/${day}/2026,Tardy,Tardy,`),
        'Stone,Ada,,2028,Grade 11,11/04/2026,Absent Excused,Illness,',
        'Vale,Cy,,2039,Kindergarten,11/05/2026,Absent Unexcused,Absent,',
        'Vale,Cy,,2039,Kindergarten,11/06/2026,Absent Unexcused,Absent,',
        'Moss,Dee,,2030,Grade 9,11/09/2026,Tardy,Tardy,',
      ].join('\n'),
    );
    const at = (threshold: number) =>
      createEngine({ template: absences, viewKey: 'monthly', data: longer.data, settings: { chronicThreshold: threshold } }).value('chronicStudents', november);
    expect(at(10)).toEqual({ value: 2, rows: 4, hits: 2 });
    expect(at(15)).toEqual({ value: 1, rows: 4, hits: 1 });
  });

  it('starts its figures on the first date in the file', () => {
    // Nothing is known about the week before the file begins, so it has no figure. It is not a week with no absences.
    expect(engine.reach!.start).toBe(Date.UTC(2026, 10, 2));
    expect(engine.covers(periodOf('week', Date.UTC(2026, 9, 28)))).toBe(false);
    expect(engine.covers(periodOf('week', Date.UTC(2026, 10, 2)))).toBe(true);
  });

  it('gives no attendance rate until enrolment is typed in', () => {
    expect(value('enrolled')).toBeNull();
    expect(value('attendanceRate')).toBeNull();
    const view = absences.views.monthly!;
    const written = standfirsts(view).map((way) => fillText(way, { engine, period: november }));
    expect(written[0]).toBeNull();
    expect(written[1]).toBe('3 students were absent for 4 days between them in November 2026, and there were 3 days with a tardy.');
  });

  it('works out the rate from enrolment and school days', () => {
    const v = (key: string) => withEnrollment.value(key, november).value;
    expect(v('enrolled')).toBe(35);
    expect(v('possibleDays')).toBe(140);
    expect(v('attendedDays')).toBe(136);
    expect(v('attendanceRate')).toBeCloseTo(136 / 140, 12);
    const rates = byGroup(withEnrollment, 'attendanceRate', 'division');
    expect(rates.get('Upper School')).toBeCloseTo(38 / 40, 12);
    expect(rates.get('Middle School')).toBeCloseTo(19 / 20, 12);
    expect(rates.get('Lower School')).toBeCloseTo(79 / 80, 12);
    expect(byGroup(withEnrollment, 'enrolled', 'division')).toEqual(new Map([['Lower School', 20], ['Upper School', 10], ['Middle School', 5]]));
    expect(fillText(standfirsts(absences.views.monthly!)[0], { engine: withEnrollment, period: november })).toBe(
      'Attendance was 97.1% in November 2026. 3 students were absent for 4 days between them, and there were 3 days with a tardy.',
    );
  });

  it('gives no whole-school rate while one division has no number, and still gives the others', () => {
    const partial = createEngine({ template: absences, viewKey: 'monthly', data, settings: { enrollment: [enrolled[0], enrolled[1], { label: 'Lower School', value: 0 }] } });
    expect(partial.value('attendanceRate', november).value).toBeNull();
    const rates = byGroup(partial, 'attendanceRate', 'division');
    expect(rates.get('Upper School')).toBeCloseTo(38 / 40, 12);
    expect(rates.get('Lower School')).toBeNull();
  });

  it('counts only the divisions the file covers', () => {
    // One division's own export: the other divisions' numbers stay out of the total.
    const upperOnly = read(absences, [ABSENCE_HEADER, ...csv.split('\n').filter((line) => line.includes('Grade 11'))].join('\n'));
    const one = createEngine({ template: absences, viewKey: 'monthly', data: upperOnly.data, settings: { enrollment: enrolled } });
    expect(one.value('enrolled', november).value).toBe(10);
    // Two school days in this smaller file, two days absent.
    expect(one.value('attendanceRate', november).value).toBeCloseTo(18 / 20, 12);
  });

  it('follows division rules the user changes', () => {
    const rules = [{ label: 'Early Years', keywords: ['kindergarten'] }, ...(absences.settings.find((s) => s.key === 'divisionRules')!.default as object[])];
    const changed = createEngine({ template: absences, viewKey: 'monthly', data, settings: { divisionRules: rules } });
    expect(byGroup(changed, 'tardyDays', 'division').get('Early Years')).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// The made-up sample, counted here from the file's text with no app code.
interface Mark { student: string; grade: string; day: string; category: string; excuse: string }
const marks: Mark[] = sampleText('attendance-absences-sample.csv')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => {
    const [last, first, , , grade, date, category, excuse] = line.split(',');
    return { student: `${last}|${first}|${grade}`, grade, day: `${date.slice(6)}-${date.slice(0, 2)}-${date.slice(3, 5)}`, category, excuse };
  });
const divisionOf = (grade: string) => {
  const n = Number(grade.replace('Grade ', ''));
  return n >= 9 ? 'Upper School' : n >= 6 ? 'Middle School' : 'Lower School';
};
const distinct = <T>(items: T[]) => new Set(items).size;
const isAbsent = (m: Mark) => m.category === 'Absent Excused' || m.category === 'Absent Unexcused';
function counted(items: Mark[], allDays: Mark[]) {
  const absent = items.filter(isAbsent);
  const days = distinct(allDays.map((m) => m.day));
  const perStudent = new Map<string, Set<string>>();
  for (const m of absent) perStudent.set(m.student, (perStudent.get(m.student) ?? new Set()).add(m.day));
  return {
    absentDays: distinct(absent.map((m) => `${m.student}|${m.day}`)),
    unexcusedDays: distinct(absent.filter((m) => m.category === 'Absent Unexcused').map((m) => `${m.student}|${m.day}`)),
    tardyDays: distinct(items.filter((m) => m.category === 'Tardy').map((m) => `${m.student}|${m.day}`)),
    classesMissed: absent.length,
    studentsAbsent: perStudent.size,
    schoolDays: days,
    chronicStudents: [...perStudent.values()].filter((set) => set.size / days >= 0.1).length,
  };
}
const inMonth = (month: string) => marks.filter((m) => m.day.startsWith(month));

describe('Division Attendance on the absences sample', () => {
  const { mapping, data } = read(absences, sampleText('attendance-absences-sample.csv'));
  const monthly = createEngine({ template: absences, viewKey: 'monthly', data });
  const quarterly = createEngine({ template: absences, viewKey: 'quarterly', data });
  const annual = createEngine({ template: absences, viewKey: 'annual', data });
  const KEYS = ['absentDays', 'unexcusedDays', 'tardyDays', 'classesMissed', 'studentsAbsent', 'schoolDays', 'chronicStudents'] as const;

  it('matches every column it uses and reads every date', () => {
    for (const field of absences.fields) expect(mapping[field.key], field.key).not.toBeNull();
    expect(data.rows).toHaveLength(marks.length);
    expect(data.issues.date.unreadable).toBe(0);
    expect(monthly.asOf).toBe(Date.UTC(2026, 10, 21) - 1);
  });

  it('gives each month the counts worked out from the file', () => {
    for (const month of ['2026-08', '2026-09', '2026-10', '2026-11']) {
      const period = periodOf('month', Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 15));
      const expected = counted(inMonth(month), inMonth(month));
      expect(expected.absentDays, month).toBeGreaterThan(50);
      for (const key of KEYS) expect(monthly.value(key, period).value, `${key} in ${month}`).toBe(expected[key]);
    }
  });

  it('gives the quarter and the year to date', () => {
    const q4 = marks.filter((m) => m.day >= '2026-10-01');
    const expectedQuarter = counted(q4, q4);
    for (const key of KEYS) expect(quarterly.value(key, quarterly.period()).value, key).toBe(expectedQuarter[key]);
    expect(quarterly.period().label).toBe('Q4 2026');
    const expectedYear = counted(marks, marks);
    for (const key of KEYS) expect(annual.value(key, annual.period()).value, key).toBe(expectedYear[key]);
    expect(annual.period().label).toBe('2026–27');
  });

  it('gives each division, grade and day of the week in October', () => {
    const october = periodOf('month', Date.UTC(2026, 9, 15));
    const rows = inMonth('2026-10');
    const divisions = new Map(monthly.breakdown('absentDays', october, 'division').map((g) => [g.name, g.result.value]));
    for (const name of ['Upper School', 'Middle School', 'Lower School']) {
      const own = rows.filter((m) => divisionOf(m.grade) === name);
      expect(divisions.get(name), name).toBe(counted(own, rows).absentDays);
      expect(monthly.value('chronicStudents', october, { field: 'division', op: 'eq', value: name }).value, name).toBe(counted(own, rows).chronicStudents);
    }
    const chronicByDivision = new Map(monthly.breakdown('chronicStudents', october, 'division').map((g) => [g.name, g.result.value]));
    for (const name of ['Upper School', 'Middle School', 'Lower School']) {
      expect(chronicByDivision.get(name), name).toBe(counted(rows.filter((m) => divisionOf(m.grade) === name), rows).chronicStudents);
    }
    const grades = new Map(monthly.breakdown('tardyDays', october, 'gradeLevel').map((g) => [g.name, g.result.value]));
    for (const grade of new Set(rows.map((m) => m.grade))) expect(grades.get(grade), grade).toBe(counted(rows.filter((m) => m.grade === grade), rows).tardyDays);
    const reasons = new Map(monthly.breakdown('absentDays', october, 'excuse').map((g) => [g.name, g.result.value]));
    expect(reasons.get('Illness')).toBe(counted(rows.filter((m) => m.excuse === 'Illness'), rows).absentDays);
    const weekdays = new Map(monthly.breakdown('absentDays', october, 'weekday').map((g) => [g.name, g.result.value]));
    const monday = rows.filter((m) => new Date(`${m.day}T00:00:00Z`).getUTCDay() === 1);
    expect(weekdays.get('Monday')).toBe(counted(monday, rows).absentDays);
  });

  it('gives the attendance rate for November once enrolment is typed in', () => {
    // The sample school has 240 students: 121 in the seven youngest grades, 51 in three, 68 in four.
    const enrollment = [
      { label: 'Lower School', value: 121 },
      { label: 'Middle School', value: 51 },
      { label: 'Upper School', value: 68 },
    ];
    const engine = createEngine({ template: absences, viewKey: 'monthly', data, settings: { enrollment } });
    const rows = inMonth('2026-11');
    const expected = counted(rows, rows);
    expect(expected.schoolDays).toBe(14);
    expect(engine.value('attendanceRate', november).value).toBeCloseTo(1 - expected.absentDays / (240 * 14), 12);
    const upper = counted(rows.filter((m) => divisionOf(m.grade) === 'Upper School'), rows);
    const rates = new Map(engine.breakdown('attendanceRate', november, 'division').map((g) => [g.name, g.result.value]));
    expect(rates.get('Upper School')).toBeCloseTo(1 - upper.absentDays / (68 * 14), 12);
    // One week: five school days.
    const week = periodOf('week', Date.UTC(2026, 10, 3));
    const inWeek = rows.filter((m) => m.day >= '2026-11-02' && m.day <= '2026-11-08');
    expect(engine.value('attendanceRate', week).value).toBeCloseTo(1 - counted(inWeek, inWeek).absentDays / (240 * 5), 12);
  });
});

// ---------------------------------------------------------------------------------------------
const SUMMARY_HEADER =
  'Student Name,Class Attendance Rate (%),Daily Attendance Rate (%),Present,Present Days,Unexcused Absence Classes,Unexcused Absence Days,Excused Absence Classes,Excused Absence Days,Unexcused Tardy Classes,Unexcused Tardy Days,Excused Tardy Classes,Excused Tardy Days';
const loadedAt = Date.UTC(2026, 11, 3, 9, 30);

describe('Attendance Summary on totals counted by hand', () => {
  const csv = [
    SUMMARY_HEADER,
    'A One,100,100,15,3,-,-,-,-,-,-,-,-', // 3 of 3 days
    'B Two,66,66,10,2,-,-,5,1,-,-,-,-', // 2 of 3, one excused absence
    'C Three,93,100,13,2,-,-,-,-,1,1,-,-', // tardy counts as attended: 3 of 3
    'D Four,0,0,-,-,10,2,5,1,-,-,-,-', // 0 of 3
    'E Five,90,90,45,9,2,1,-,-,-,-,-,-', // 9 of 10
  ].join('\n');
  const { mapping, data } = read(summary, csv);
  const engine = createEngine({ template: summary, viewKey: 'monthly', data, loadedAt });
  const period = engine.period();
  const value = (key: string) => engine.value(key, period).value;

  it('matches the count columns and does not take the name', () => {
    for (const field of summary.fields.filter((f) => f.type === 'number')) expect(mapping[field.key], field.key).not.toBeNull();
    expect(mapping.student ?? null).toBeNull();
    expect(JSON.stringify(data.rows)).not.toContain('Two');
  });

  it('reads a dash as none, with nothing flagged as unreadable', () => {
    for (const [key, issue] of Object.entries(data.issues)) expect(issue.unreadable, key).toBe(0);
    expect(data.rows[0][data.fieldKeys.indexOf('unexcusedAbsenceDays')]).toBeNull();
  });

  it('is dated by the day it was loaded', () => {
    expect(engine.undated).toBe(true);
    expect(engine.asOf).toBe(loadedAt);
    expect(period.label).toBe('December 2026');
  });

  it('adds up the file', () => {
    expect(value('students')).toBe(5);
    expect(value('attendedTotal')).toBe(17);
    expect(value('daysTotal')).toBe(22);
    expect(value('dailyRate')).toBeCloseTo(17 / 22, 12);
    expect(value('absentTotal')).toBe(5);
    expect(value('unexcusedTotal')).toBe(3);
    expect(value('excusedTotal')).toBe(2);
    expect(value('tardyTotal')).toBe(1);
    expect(value('classesMissed')).toBe(22);
    expect(value('noAbsence')).toBe(2);
    // Only the student with ten days counted is judged, and one day in ten is the line.
    expect(value('chronicStudents')).toBe(1);
    expect(value('studentsJudged')).toBe(1);
  });

  it('sorts students into bands by their own rate', () => {
    const bands = ['100%', '90 to 99%', '80 to 89%', 'Below 80%'];
    expect(engine.breakdown('students', period, 'rateBand', { groups: bands }).map((g) => g.result.value)).toEqual([2, 1, 0, 2]);
    // A band with no student has no total, which the table shows as a dash.
    expect(engine.breakdown('absentTotal', period, 'rateBand', { groups: bands }).map((g) => g.result.value)).toEqual([0, 1, null, 4]);
  });
});

describe('Attendance Summary on the summary sample', () => {
  const text = sampleText('attendance-summary-sample.csv');
  const n = (cell: string) => (cell === '-' ? 0 : Number(cell));
  const students = text
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => {
      const c = line.split(',');
      const absent = n(c[6]) + n(c[8]);
      const tardy = n(c[10]) + n(c[12]);
      return { present: n(c[4]), unexcused: n(c[6]), absent, tardy, days: n(c[4]) + absent + tardy, classes: n(c[5]) + n(c[7]), exportedRate: Number(c[2]) };
    });
  const total = (pick: (s: (typeof students)[number]) => number) => students.reduce((sum, s) => sum + pick(s), 0);
  const { data } = read(summary, text);
  const engine = createEngine({ template: summary, viewKey: 'monthly', data, loadedAt });
  const period = engine.period();
  const value = (key: string) => engine.value(key, period).value;

  it('adds up to the totals worked out from the file', () => {
    expect(students).toHaveLength(240);
    expect(value('students')).toBe(240);
    expect(value('attendedTotal')).toBe(total((s) => s.present + s.tardy));
    expect(value('daysTotal')).toBe(total((s) => s.days));
    expect(value('dailyRate')).toBeCloseTo(total((s) => s.present + s.tardy) / total((s) => s.days), 12);
    expect(value('absentTotal')).toBe(total((s) => s.absent));
    expect(value('unexcusedTotal')).toBe(total((s) => s.unexcused));
    expect(value('tardyTotal')).toBe(total((s) => s.tardy));
    expect(value('classesMissed')).toBe(total((s) => s.classes));
    expect(value('noAbsence')).toBe(students.filter((s) => s.absent === 0).length);
    expect(value('chronicStudents')).toBe(students.filter((s) => s.days >= 10 && (s.absent / s.days) * 100 >= 10).length);
  });

  it("agrees with the file's own rate column, student by student", () => {
    // The export rounds each student's rate down to a whole percent.
    const at = data.fieldKeys.indexOf('presentDays');
    engine.rows.forEach((row, i) => {
      expect(data.rows[i][at]).toBe(students[i].present || null);
      expect(Math.floor((row.attendedPercent as number) + 1e-9)).toBe(students[i].exportedRate);
    });
  });

  it('agrees with the absences sample, which is the same made-up term', () => {
    const rows = inMonth('2026-11');
    expect(value('absentTotal')).toBe(counted(rows, rows).absentDays);
    expect(value('daysTotal')).toBe(240 * 14);
  });
});
