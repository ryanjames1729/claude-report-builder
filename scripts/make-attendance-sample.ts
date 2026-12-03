/**
 * Writes three made-up attendance files from one made-up school term, in the shapes
 * schools commonly export. Everything here is invented: the names, the grades, the days.
 * Same output every run.
 *
 *   node scripts/make-attendance-sample.ts
 *
 * samples/attendance-absences-sample.csv   one row per absence or tardy, per class for older
 *                                          students, 17 August to 20 November 2026. No rows
 *                                          for students who were present.
 * samples/attendance-summary-sample.csv    one row of totals per student for 2 to 20 November,
 *                                          with a dash where a count is zero and no dates.
 *
 * samples/attendance-daily-sample.csv      one row per student per school day for the whole term,
 *                                          with a code of Present, Late, Absent or Excused Absent.
 *
 * All three come from the same term, so the days absent agree between them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(20260817);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

const FIRST = ['Avery', 'Jordan', 'Sam', 'Priya', 'Mateo', 'Hana', 'Noor', 'Eli', 'Rosa', 'Theo', 'Imani', 'Lena', 'Kai', 'Maya', 'Omar', 'Tess', 'Ravi', 'Juno', 'Cole', 'Anya'];
const LAST = ['Lindqvist', 'Okafor', 'Whitlock', 'Raman', 'Alvarez', 'Sato', 'Haddad', 'Brandt', 'Castellan', 'Nakamura', 'Brooks', 'Fischer', 'Marlowe', 'Idowu', 'Petrov', 'Quinn'];

const GRADES = ['Junior Kindergarten', 'Kindergarten', ...Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`)];
/** The year a student in each grade finishes Grade 12, for the 2026–27 school year. */
const gradYear = (grade: number) => 2027 + (13 - grade);
/** Younger students have one roll call a day. From Grade 6 up, attendance is taken in each of five classes. */
const classesPerDay = (grade: number) => (grade >= 7 ? 5 : 1);

const STUDENTS = 240;
const CHRONIC = 14;

// Every student has a different made-up name.
const names = FIRST.flatMap((first) => LAST.map((last) => ({ first, last }))).sort(() => random() - 0.5).slice(0, STUDENTS);
const students = names.map((name, i) => {
  const grade = i % GRADES.length;
  return { ...name, grade, base: 0.012 + random() * 0.028 + (grade >= 10 ? 0.006 : 0), late: 0.004 + random() * 0.018 };
});
for (const i of students.map((_, at) => at).sort(() => random() - 0.5).slice(0, CHRONIC)) students[i].base = 0.13 + random() * 0.1;

const HOLIDAYS = new Set(['2026-09-07', '2026-10-12', '2026-11-11']);
const WEEKDAY_FACTOR = [0, 1.45, 0.85, 0.8, 0.9, 1.3, 0]; // Sunday first: Mondays and Fridays are worse
const EXCUSED = [
  { weight: 55, excuse: 'Illness', note: 'Illness' },
  { weight: 20, excuse: "Doctor's Appt", note: 'Appointment' },
  { weight: 25, excuse: 'Approved Absence', note: 'Approved by the office' },
];
function excused() {
  let r = random() * 100;
  for (const item of EXCUSED) {
    r -= item.weight;
    if (r < 0) return item;
  }
  return EXCUSED[0];
}

const two = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
const usDate = (isoDay: string) => `${isoDay.slice(5, 7)}/${isoDay.slice(8, 10)}/${isoDay.slice(0, 4)}`;

const schoolDays: { day: string; weekday: number }[] = [];
for (let d = new Date(Date.UTC(2026, 7, 17)); d <= new Date(Date.UTC(2026, 10, 20)); d = new Date(d.getTime() + 86_400_000)) {
  const weekday = d.getUTCDay();
  if (weekday !== 0 && weekday !== 6 && !HOLIDAYS.has(iso(d))) schoolDays.push({ day: iso(d), weekday });
}

type Mark = { category: 'Absent Excused' | 'Absent Unexcused' | 'Tardy'; excuse: string; comment: string };
interface StudentDay {
  student: number;
  day: string;
  classes: number;
  /** One mark per class that was missed or arrived at late. Empty when the student was there all day. */
  marks: Mark[];
}

const term: StudentDay[] = [];
students.forEach((s, student) => {
  const classes = classesPerDay(s.grade);
  for (const { day, weekday } of schoolDays) {
    const marks: Mark[] = [];
    const roll = random();
    const away = s.base * WEEKDAY_FACTOR[weekday];
    if (roll < away * 0.62) {
      // A whole day away, with a reason on file.
      const reason = excused();
      for (let c = 0; c < classes; c++) marks.push({ category: 'Absent Excused', excuse: reason.excuse, comment: `${reason.note} [via pass]` });
    } else if (roll < away) {
      // Unexcused. Older students often miss only a class or two.
      const missed = classes === 1 || random() < 0.4 ? classes : 1 + Math.floor(random() * 2);
      for (let c = 0; c < missed; c++) marks.push({ category: 'Absent Unexcused', excuse: 'Absent', comment: '[via roll]' });
    } else if (roll < away + s.late) {
      marks.push(random() < 0.75 ? { category: 'Tardy', excuse: 'Tardy', comment: '[via roll]' } : { category: 'Tardy', excuse: 'Ex-Tardy', comment: 'Late bus [via pass]' });
    }
    term.push({ student, day, classes, marks });
  }
});

mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });

// --- The list of absences and tardies: nothing for a student who was present.
const absenceRows = ['Last Name,First Name,Nick Name,Grad Year,Grade Level,Date,Excuse Category,Excuse,Comment'];
for (const entry of term) {
  const s = students[entry.student];
  for (const mark of entry.marks) {
    absenceRows.push([s.last, s.first, '', gradYear(s.grade), GRADES[s.grade], usDate(entry.day), mark.category, mark.excuse, mark.comment].join(','));
  }
}
writeFileSync(new URL('../samples/attendance-absences-sample.csv', import.meta.url), absenceRows.join('\n') + '\n');

// --- The summary: one row per student for 2 to 20 November, a dash for zero.
const dash = (n: number) => (n === 0 ? '-' : String(n));
const summaryRows = [
  'Student Name,Class Attendance Rate (%),Daily Attendance Rate (%),Present,Present Days,Unexcused Absence Classes,Unexcused Absence Days,Excused Absence Classes,Excused Absence Days,Unexcused Tardy Classes,Unexcused Tardy Days,Excused Tardy Classes,Excused Tardy Days',
];
students.forEach((s, student) => {
  const n = { present: 0, presentDays: 0, uaClasses: 0, uaDays: 0, eaClasses: 0, eaDays: 0, utClasses: 0, utDays: 0, etClasses: 0, etDays: 0 };
  let classes = 0;
  for (const entry of term) {
    if (entry.student !== student || entry.day < '2026-11-02') continue;
    classes += entry.classes;
    const unexcused = entry.marks.filter((m) => m.category === 'Absent Unexcused').length;
    const excusedCount = entry.marks.filter((m) => m.category === 'Absent Excused').length;
    const lateUnexcused = entry.marks.filter((m) => m.excuse === 'Tardy').length;
    const lateExcused = entry.marks.filter((m) => m.excuse === 'Ex-Tardy').length;
    n.uaClasses += unexcused;
    n.eaClasses += excusedCount;
    n.utClasses += lateUnexcused;
    n.etClasses += lateExcused;
    n.present += entry.classes - entry.marks.length;
    // Each day is one thing: absent if any class was missed, else tardy, else present.
    if (unexcused) n.uaDays++;
    else if (excusedCount) n.eaDays++;
    else if (lateUnexcused) n.utDays++;
    else if (lateExcused) n.etDays++;
    else n.presentDays++;
  }
  const days = n.presentDays + n.uaDays + n.eaDays + n.utDays + n.etDays;
  const classRate = Math.floor(((n.present + n.utClasses + n.etClasses) / classes) * 100);
  const dayRate = Math.floor(((n.presentDays + n.utDays + n.etDays) / days) * 100);
  summaryRows.push(
    [`${s.first} ${s.last}`, classRate, dayRate, dash(n.present), dash(n.presentDays), dash(n.uaClasses), dash(n.uaDays), dash(n.eaClasses), dash(n.eaDays), dash(n.utClasses), dash(n.utDays), dash(n.etClasses), dash(n.etDays)].join(','),
  );
});
writeFileSync(new URL('../samples/attendance-summary-sample.csv', import.meta.url), summaryRows.join('\n') + '\n');

// --- The daily records: every student on every school day, newest day first.
const REASON_CODES: Record<string, string> = { Illness: 'IL', "Doctor's Appt": 'DOAP', 'Approved Absence': 'AA', Absent: 'A', Tardy: 'UT', 'Ex-Tardy': 'ET' };
const dailyRows = ['Student SIS ID,Student Name,Date,Daily Attendance Code,Reason - First Class of the Day,Reason Code - First Class of the Day'];
for (const entry of [...term].sort((a, b) => (a.day === b.day ? a.student - b.student : a.day < b.day ? 1 : -1))) {
  const s = students[entry.student];
  // The day takes the most serious mark on it: an unexcused absence, then an excused one, then a late arrival.
  const mark =
    entry.marks.find((m) => m.category === 'Absent Unexcused') ?? entry.marks.find((m) => m.category === 'Absent Excused') ?? entry.marks[0];
  const code = !mark ? 'Present' : mark.category === 'Absent Unexcused' ? 'Absent' : mark.category === 'Absent Excused' ? 'Excused Absent' : 'Late';
  dailyRows.push([6_500_000 + entry.student * 1_931, `${s.first} ${s.last}`, entry.day, code, mark?.excuse ?? '', mark ? REASON_CODES[mark.excuse] : ''].join(','));
}
writeFileSync(new URL('../samples/attendance-daily-sample.csv', import.meta.url), dailyRows.join('\n') + '\n');

console.log(
  `attendance: ${absenceRows.length - 1} absence and tardy rows, ${summaryRows.length - 1} students in the summary, ${dailyRows.length - 1} daily records`,
);
