/**
 * Writes a made-up attendance export to samples/attendance-sample.csv. Everything here is
 * invented: the student IDs, the grades, the days. There are no names. Same output every run.
 *
 *   node scripts/make-attendance-sample.ts
 *
 * About 120 students in three divisions, one row per student per school day,
 * 17 August to 20 November 2026, with three made-up holidays left out.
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

const GRADES = ['K', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const divisionOf = (grade: string) =>
  GRADES.indexOf(grade) <= 5 ? 'Lower School' : GRADES.indexOf(grade) <= 8 ? 'Middle School' : 'Upper School';

const STUDENTS = 120;
const CHRONIC = 10;

// Made-up IDs, S-1001 upward with gaps, grades spread evenly.
let nextId = 1001;
const students = Array.from({ length: STUDENTS }, (_, i) => {
  nextId += 1 + Math.floor(random() * 3);
  const grade = GRADES[i % GRADES.length];
  return { id: `S-${nextId}`, grade, division: divisionOf(grade), chronic: false, base: 0 };
});

// Pick the students who miss a lot, spread across the school.
const order = students.map((_, i) => i).sort(() => random() - 0.5);
for (const i of order.slice(0, CHRONIC)) {
  students[i].chronic = true;
  students[i].base = 0.14 + random() * 0.1;
}
for (const s of students) {
  if (!s.chronic) s.base = 0.012 + random() * 0.03 + (s.division === 'Upper School' ? 0.004 : 0);
}

const HOLIDAYS = new Set(['2026-09-07', '2026-10-12', '2026-11-11']);
const WEEKDAY_FACTOR = [0, 1.45, 0.85, 0.8, 0.9, 1.3, 0]; // Sunday first: Monday and Friday are higher
const REASONS = [
  { weight: 40, text: 'Illness' },
  { weight: 20, text: 'Appointment' },
  { weight: 15, text: 'Family' },
  { weight: 25, text: 'Unexplained' },
];

function reason(): string {
  let r = random() * 100;
  for (const item of REASONS) {
    r -= item.weight;
    if (r < 0) return item.text;
  }
  return 'Illness';
}

const lines = ['Date,Student ID,Grade,Division,Status,Reason'];
const end = Date.UTC(2026, 10, 20);
for (let t = Date.UTC(2026, 7, 17); t <= end; t += 86_400_000) {
  const date = new Date(t);
  const factor = WEEKDAY_FACTOR[date.getUTCDay()];
  const iso = date.toISOString().slice(0, 10);
  if (factor === 0 || HOLIDAYS.has(iso)) continue;
  for (const s of students) {
    let status = 'Present';
    let why = '';
    const r = random();
    const away = Math.min(0.6, s.base * factor);
    if (r < away) {
      status = random() < 0.3 ? 'Excused' : 'Absent';
      why = reason();
    } else if (r < away + 0.018) {
      status = 'Tardy';
    }
    lines.push([iso, s.id, s.grade, s.division, status, why].join(','));
  }
}

mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });
writeFileSync(new URL('../samples/attendance-sample.csv', import.meta.url), lines.join('\n') + '\n');
console.log(`Wrote ${lines.length - 1} rows.`);
