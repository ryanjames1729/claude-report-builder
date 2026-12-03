import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { fillText } from '../src/engine/facts';
import { periodOf } from '../src/engine/periods';
import { standfirsts, validateTemplate, viewsOf } from '../src/templates/schema';

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../templates/daily-attendance.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

const sampleText = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');
function read(csv: string) {
  const table = parseCsvText(csv);
  const mapping = autoMatch(template.fields, table.columns);
  return { mapping, data: applyMapping(template.fields, mapping, table) };
}
const HEADER = 'Student SIS ID,Student Name,Date,Daily Attendance Code,Reason - First Class of the Day,Reason Code - First Class of the Day';
const november = periodOf('month', Date.UTC(2026, 10, 10));

describe('the Daily Attendance template', () => {
  it('is valid, with all three views', () => {
    expect(viewsOf(template)).toEqual(['monthly', 'quarterly', 'annual']);
  });

  it('holds student data for the session unless the user chooses otherwise', () => {
    expect(template.defaultRetention).toBe('session');
  });
});

describe('Daily Attendance on records counted by hand', () => {
  // Three students over three school days, Monday 2 to Wednesday 4 November 2026. Cy has no row on Tuesday.
  const csv = [
    HEADER,
    '101,Ada Stone,2026-11-02,Present,,',
    '101,Ada Stone,2026-11-03,Absent,Absent,A',
    '101,Ada Stone,2026-11-04,Excused Absent,Illness,IL',
    '102,Ben Reed,2026-11-02,Late,Tardy,UT',
    '102,Ben Reed,2026-11-03,Present,,',
    '102,Ben Reed,2026-11-04,Present,,',
    '103,Cy Vale,2026-11-02,Present,,',
    "103,Cy Vale,2026-11-04,Late,Doctor's Appointment,DA",
  ].join('\n');
  const { mapping, data } = read(csv);
  const engine = createEngine({ template, viewKey: 'monthly', data });
  const value = (key: string) => engine.value(key, november).value;
  const byGroup = (key: string, by: string) => new Map(engine.breakdown(key, november, by).map((g) => [g.name, g.result.value]));

  it('matches the export columns, and takes no name and no reason code', () => {
    expect(data.fieldKeys).toEqual(['date', 'code', 'studentId', 'reason']);
    expect(mapping.student ?? null).toBeNull();
    expect(mapping.group ?? null).toBeNull();
    expect(JSON.stringify(data.rows)).not.toMatch(/Stone|Reed|Vale/);
    for (const [key, issue] of Object.entries(data.issues)) expect(issue.unreadable, key).toBe(0);
  });

  it('counts student days, absences and late days', () => {
    expect(value('studentDays')).toBe(8);
    expect(value('absentDays')).toBe(2);
    expect(value('unexcusedDays')).toBe(1);
    expect(value('excusedDays')).toBe(1);
    expect(value('lateDays')).toBe(2);
    expect(value('attendedDays')).toBe(6);
    expect(value('attendanceRate')).toBe(0.75);
    expect(value('schoolDays')).toBe(3);
  });

  it('counts students by their ID', () => {
    expect(value('students')).toBe(3);
    expect(value('studentsAbsent')).toBe(1);
    expect(value('noAbsence')).toBe(2);
  });

  it('gives each day of the week its own rate', () => {
    const rates = byGroup('attendanceRate', 'weekday');
    expect(rates.get('Monday')).toBe(1);
    expect(rates.get('Tuesday')).toBe(0.5);
    expect(rates.get('Wednesday')).toBeCloseTo(2 / 3, 12);
    expect(byGroup('schoolDaysOwn', 'weekday').get('Tuesday')).toBe(1);
  });

  it('counts the reasons recorded, for absences and late days alike', () => {
    expect(byGroup('withReason', 'reason')).toEqual(new Map([['Absent', 1], ["Doctor's Appointment", 1], ['Illness', 1], ['Tardy', 1]]));
    expect(byGroup('lateDays', 'reason').get('Tardy')).toBe(1);
  });

  it('does not call anyone chronically absent on three school days', () => {
    expect(value('chronicStudents')).toBeNull();
  });

  it('writes the opening without a comparison when there is no month before', () => {
    const written = standfirsts(template.views.monthly!).map((way) => fillText(way, { engine, period: november }));
    expect(written[0]).toBeNull();
    expect(written[1]).toBe('Attendance was 75.0% in November 2026. Students missed 2 days between them and were late on 2.');
  });

  it('starts on the first date in the file', () => {
    expect(engine.reach!.start).toBe(Date.UTC(2026, 10, 2));
    expect(engine.covers(periodOf('week', Date.UTC(2026, 9, 28)))).toBe(false);
  });

  it('follows the codes the user lists, and counts any other code as attended', () => {
    const odd = read([HEADER, '101,A B,2026-11-02,Field Trip,,', '102,C D,2026-11-02,AWOL,,', '103,E F,2026-11-02,Present,,'].join('\n'));
    const before = createEngine({ template, viewKey: 'monthly', data: odd.data });
    expect(before.value('attendanceRate', november).value).toBe(1);
    const after = createEngine({ template, viewKey: 'monthly', data: odd.data, settings: { unexcusedCodes: ['AWOL'] } });
    expect(after.value('unexcusedDays', november).value).toBe(1);
    expect(after.value('attendanceRate', november).value).toBeCloseTo(2 / 3, 12);
  });

  it('leaves out absences for a reason the school counts as attended', () => {
    const trip = read([HEADER, '101,A B,2026-11-02,Excused Absent,Field Trip,FT', '102,C D,2026-11-02,Excused Absent,Illness,IL', '103,E F,2026-11-02,Present,,'].join('\n'));
    const before = createEngine({ template, viewKey: 'monthly', data: trip.data });
    expect(before.value('absentDays', november).value).toBe(2);
    const after = createEngine({ template, viewKey: 'monthly', data: trip.data, settings: { attendedReasons: ['Field Trip'] } });
    expect(after.value('absentDays', november).value).toBe(1);
    expect(after.value('excusedDays', november).value).toBe(1);
    expect(after.value('studentsAbsent', november).value).toBe(1);
    expect(after.value('attendanceRate', november).value).toBeCloseTo(2 / 3, 12);
    // The trip still shows in the table of reasons.
    expect(after.breakdown('withReason', november, 'reason').map((g) => g.name).sort()).toEqual(['Field Trip', 'Illness']);
  });

  it('judges chronic absence once there are ten school days, against each student’s own days', () => {
    const days = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13'];
    const longer = read(
      [
        HEADER,
        // One day missed in ten: on the line. One in five recorded days: over it. None: under it.
        ...days.map((day, i) => `101,A B,2026-11-${day},${i === 0 ? 'Absent' : 'Present'},,`),
        ...days.slice(0, 5).map((day, i) => `102,C D,2026-11-${day},${i === 0 ? 'Excused Absent' : 'Present'},,`),
        ...days.map((day) => `103,E F,2026-11-${day},Late,,`),
      ].join('\n'),
    );
    const at = (chronicThreshold: number) =>
      createEngine({ template, viewKey: 'monthly', data: longer.data, settings: { chronicThreshold } }).value('chronicStudents', november);
    expect(at(10)).toEqual({ value: 2, rows: 3, hits: 2 });
    expect(at(15)).toEqual({ value: 1, rows: 3, hits: 1 });
  });

  it('adds a table by grade or division when the file has such a column', () => {
    const withGrade = read(
      [
        'Student SIS ID,Student Name,Grade Level,Date,Daily Attendance Code',
        '101,A B,Grade 9,2026-11-02,Present',
        '102,C D,Grade 9,2026-11-02,Absent',
        '103,E F,Grade 4,2026-11-02,Present',
      ].join('\n'),
    );
    expect(withGrade.mapping.group).not.toBeNull();
    const graded = createEngine({ template, viewKey: 'monthly', data: withGrade.data });
    expect(graded.hasField('group')).toBe(true);
    expect(engine.hasField('group')).toBe(false);
    const rates = new Map(graded.breakdown('attendanceRate', november, 'group').map((g) => [g.name, g.result.value]));
    expect(rates).toEqual(new Map([['Grade 4', 1], ['Grade 9', 0.5]]));
    expect(graded.breakdown('students', november, 'group').find((g) => g.name === 'Grade 9')!.result.value).toBe(2);
  });
});

// ---------------------------------------------------------------------------------------------
// The made-up sample, counted here from the file's text with no app code.
interface Day { id: string; day: string; code: string; reason: string }
const records: Day[] = sampleText('attendance-daily-sample.csv')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => {
    const [id, , day, code, reason] = line.split(',');
    return { id, day, code, reason };
  });
const isAbsent = (r: Day) => r.code === 'Absent' || r.code === 'Excused Absent';
function counted(items: Day[]) {
  const absent = items.filter(isAbsent);
  const own = new Map<string, { days: number; absent: number }>();
  for (const r of items) {
    const entry = own.get(r.id) ?? { days: 0, absent: 0 };
    entry.days += 1;
    if (isAbsent(r)) entry.absent += 1;
    own.set(r.id, entry);
  }
  return {
    studentDays: items.length,
    absentDays: absent.length,
    unexcusedDays: absent.filter((r) => r.code === 'Absent').length,
    excusedDays: absent.filter((r) => r.code === 'Excused Absent').length,
    lateDays: items.filter((r) => r.code === 'Late').length,
    students: own.size,
    noAbsence: [...own.values()].filter((s) => s.absent === 0).length,
    schoolDays: new Set(items.map((r) => r.day)).size,
    chronicStudents: [...own.values()].filter((s) => s.absent / s.days >= 0.1).length,
  };
}
const KEYS = ['studentDays', 'absentDays', 'unexcusedDays', 'excusedDays', 'lateDays', 'students', 'noAbsence', 'schoolDays', 'chronicStudents'] as const;

describe('Daily Attendance on the daily sample', () => {
  const { mapping, data } = read(sampleText('attendance-daily-sample.csv'));
  const monthly = createEngine({ template, viewKey: 'monthly', data });
  const quarterly = createEngine({ template, viewKey: 'quarterly', data });
  const annual = createEngine({ template, viewKey: 'annual', data });

  it('matches its columns and reads every date', () => {
    for (const key of ['date', 'code', 'studentId', 'reason']) expect(mapping[key], key).not.toBeNull();
    expect(data.rows).toHaveLength(records.length);
    expect(data.issues.date.unreadable).toBe(0);
    expect(monthly.asOf).toBe(Date.UTC(2026, 10, 21) - 1);
  });

  it('gives each month the figures worked out from the file', () => {
    for (const month of ['2026-08', '2026-09', '2026-10', '2026-11']) {
      const period = periodOf('month', Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 15));
      const expected = counted(records.filter((r) => r.day.startsWith(month)));
      expect(expected.absentDays, month).toBeGreaterThan(50);
      for (const key of KEYS) expect(monthly.value(key, period).value, `${key} in ${month}`).toBe(expected[key]);
      expect(monthly.value('attendanceRate', period).value, month).toBeCloseTo(1 - expected.absentDays / expected.studentDays, 12);
    }
  });

  it('gives the quarter and the year to date', () => {
    const q4 = counted(records.filter((r) => r.day >= '2026-10-01'));
    for (const key of KEYS) expect(quarterly.value(key, quarterly.period()).value, key).toBe(q4[key]);
    const year = counted(records);
    for (const key of KEYS) expect(annual.value(key, annual.period()).value, key).toBe(year[key]);
    expect(annual.period().label).toBe('2026–27');
  });

  it('gives each day of the week, week and reason in October', () => {
    const october = periodOf('month', Date.UTC(2026, 9, 15));
    const rows = records.filter((r) => r.day.startsWith('2026-10'));
    const rates = new Map(monthly.breakdown('attendanceRate', october, 'weekday').map((g) => [g.name, g.result.value]));
    ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].forEach((name, weekday) => {
      const own = rows.filter((r) => new Date(`${r.day}T00:00:00Z`).getUTCDay() === weekday);
      if (own.length === 0) return expect(rates.has(name)).toBe(false);
      expect(rates.get(name), name).toBeCloseTo(1 - counted(own).absentDays / own.length, 12);
    });
    const week = periodOf('week', Date.UTC(2026, 9, 20));
    const inWeek = records.filter((r) => r.day >= '2026-10-19' && r.day <= '2026-10-25');
    expect(monthly.value('attendanceRate', week).value).toBeCloseTo(1 - counted(inWeek).absentDays / inWeek.length, 12);
    const reasons = new Map(monthly.breakdown('withReason', october, 'reason').map((g) => [g.name, g.result.value]));
    for (const reason of new Set(rows.map((r) => r.reason).filter(Boolean))) expect(reasons.get(reason), reason).toBe(rows.filter((r) => r.reason === reason).length);
  });

  it('agrees with the list-of-absences sample, which is the same made-up term', () => {
    const days = new Set(
      sampleText('attendance-absences-sample.csv')
        .trim()
        .split('\n')
        .slice(1)
        .map((line) => line.split(','))
        .filter((c) => c[5].startsWith('10/') && c[6].startsWith('Absent'))
        .map((c) => `${c[0]}|${c[1]}|${c[4]}|${c[5]}`),
    );
    expect(monthly.value('absentDays', periodOf('month', Date.UTC(2026, 9, 15))).value).toBe(days.size);
  });
});
