/**
 * Writes a made-up retention watch list: one row per student who may not return next year,
 * with a chance of leaving from 0 to 1. Everything here is invented: the names, the schools,
 * the notes. Same output every run.
 *
 *   node scripts/make-retention-sample.ts
 *
 * samples/retention-sample.csv   students added to the list from 17 August to 19 November 2026,
 *                                in a made-up school of 480 students with 36 in its graduating class.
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
const random = mulberry32(20261120);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
/** Picks by weight: [[item, weight], ...]. */
function weighted<T>(items: readonly (readonly [T, number])[]): T {
  let r = random() * items.reduce((total, [, weight]) => total + weight, 0);
  for (const [item, weight] of items) {
    r -= weight;
    if (r < 0) return item;
  }
  return items[0][0];
}

const FIRST = ['Avery', 'Jordan', 'Sam', 'Priya', 'Mateo', 'Hana', 'Noor', 'Eli', 'Rosa', 'Theo', 'Imani', 'Lena', 'Kai', 'Maya', 'Omar', 'Tess', 'Ravi', 'Juno', 'Cole', 'Anya'];
const LAST = ['Lindqvist', 'Okafor', 'Whitlock', 'Raman', 'Alvarez', 'Sato', 'Haddad', 'Brandt', 'Castellan', 'Nakamura', 'Brooks', 'Fischer', 'Marlowe', 'Idowu', 'Petrov', 'Quinn'];

/** Grade, division, and how often a student there lands on the list. The transition years are the risky ones. */
const GRADES = [
  ['Junior Kindergarten', 'Lower School', 1],
  ['Kindergarten', 'Lower School', 1],
  ['Grade 1', 'Lower School', 2],
  ['Grade 2', 'Lower School', 1],
  ['Grade 3', 'Lower School', 1],
  ['Grade 4', 'Lower School', 2],
  ['Grade 5', 'Lower School', 7],
  ['Grade 6', 'Middle School', 2],
  ['Grade 7', 'Middle School', 6],
  ['Grade 8', 'Middle School', 9],
  ['Grade 9', 'Upper School', 3],
  ['Grade 10', 'Upper School', 4],
  ['Grade 11', 'Upper School', 1],
] as const;

const SCHOOLS = [
  ['Northgate Academy', 12],
  ['Riverbend School', 9],
  ['Hollis Day School', 5],
  ['Cedar Ridge Charter', 3],
  ['St. Alder Preparatory', 2],
  ['Lakemont High', 2],
  ['', 9],
] as const;

const REASONS = [
  ['Exploring Options', 14],
  ['Financial', 8],
  ['Relocation', 5],
  ['Academic Fit', 5],
  ['Social', 4],
  ['Athletics', 3],
  ['Program Fit', 3],
  ['Family Legacy', 2],
  ['Commute', 2],
] as const;

const ACTIONS = ['Meeting scheduled with the division head', 'Family met with the head of school', 'Tour of the next division offered', 'Family declined a meeting', 'Advisor is checking in each week', 'Financial aid review under way'];

const two = (n: number) => String(n).padStart(2, '0');
const START = Date.UTC(2026, 7, 17);
const DAYS = 96; // through 20 November 2026
function day(): string {
  for (;;) {
    const d = new Date(START + Math.floor(random() * DAYS) * 86_400_000);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) return `${two(d.getUTCMonth() + 1)}/${two(d.getUTCDate())}/${d.getUTCFullYear()}`;
  }
}

const cell = (text: string) => (/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
const names = FIRST.flatMap((first) => LAST.map((last) => ({ first, last }))).sort(() => random() - 0.5);

const STUDENTS = 52;
/**
 * Two students are recorded in the division they are moving up to, not the one their grade
 * belongs to. Real lists have a few of these, and the report then shows the list both ways.
 */
const RECORDED_AHEAD = new Set([11, 19]);
const NEXT_DIVISION: Record<string, string> = { 'Lower School': 'Middle School', 'Middle School': 'Upper School' };
const rows = [
  ['Date Added', 'First', 'Last', 'Grade', 'Division', 'Projected Attrition', 'Projected Return', 'Status', 'Competitor School', 'Transcript/Recs Requested', 'Notes', 'Retention Committee Action Items', 'Reason for Withdrawal'].join(','),
];
for (let i = 0; i < STUDENTS; i += 1) {
  const [grade, usualDivision] = weighted(GRADES.map(([g, d, weight]) => [[g, d] as const, weight] as const));
  const division = RECORDED_AHEAD.has(i) ? (NEXT_DIVISION[usualDivision] ?? usualDivision) : usualDivision;
  const chance = weighted([[1, 20], [0.75, 8], [0.5, 14], [0.25, 8], [0.1, 2]] as const);
  // A few of the students who are leaving have already gone.
  const withdrawn = chance === 1 && random() < 0.3;
  const school = weighted(SCHOOLS);
  const reasons = new Set<string>([weighted(REASONS)]);
  if (random() < 0.35) reasons.add(weighted(REASONS));
  const transcript = chance >= 0.75 ? weighted([['Yes', 6], ['Not Yet', 1], ['', 3]] as const) : chance === 0.5 ? weighted([['Yes', 2], ['', 8]] as const) : '';
  const action = withdrawn ? 'N/A' : weighted([[pick(ACTIONS), 4], ['N/A', 2], ['', 4]] as const);
  const stay = Number((1 - chance).toFixed(2));
  rows.push(
    [day(), names[i].first, names[i].last, grade, division, String(chance), String(stay), withdrawn ? 'Mid-Year Withdrawal' : '', school, transcript, [...reasons].join('; '), action, '']
      .map(cell)
      .join(','),
  );
}

mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });
writeFileSync(new URL('../samples/retention-sample.csv', import.meta.url), rows.join('\n') + '\n');
console.log(`samples/retention-sample.csv: ${rows.length - 1} students`);
