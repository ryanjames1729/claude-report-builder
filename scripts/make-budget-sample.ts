/**
 * Writes made-up department budget exports to samples/. Everything here is invented.
 * Same output every run.
 *
 *   node scripts/make-budget-sample.ts
 *
 *   budget-sample.csv           a row per department, category and month, two years from 1 July 2025.
 *                               2025-26 has actuals for every month. 2026-27 has budget for every
 *                               month and actuals for July to November 2026 only.
 *   budget-snapshot-sample.csv  one row per department and category, no dates: the 2026-27 budget
 *                               and actual to date, matching the dated file.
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
const random = mulberry32(20261201);

// Annual 2026-27 budget (a multiple of 12) and how fast each line is spending against an even pace.
const LINES: { department: string; category: string; annual: number; pace: number }[] = [
  { department: 'Technology', category: 'Software licences', annual: 96000, pace: 1.05 },
  { department: 'Technology', category: 'Hardware', annual: 72000, pace: 0.9 },
  { department: 'Technology', category: 'Network services', annual: 48000, pace: 1.0 },
  { department: 'Technology', category: 'Training', annual: 12000, pace: 0.6 },
  { department: 'Technology', category: 'Device repairs', annual: 18000, pace: 2.6 },
  { department: 'Technology', category: 'Supplies', annual: 9600, pace: 0.85 },
  { department: 'Facilities', category: 'Utilities', annual: 180000, pace: 1.0 },
  { department: 'Facilities', category: 'Cleaning', annual: 84000, pace: 1.02 },
  { department: 'Facilities', category: 'Grounds', annual: 36000, pace: 0.8 },
  { department: 'Facilities', category: 'Repairs', annual: 60000, pace: 1.1 },
  { department: 'Facilities', category: 'Emergency repairs', annual: 15600, pace: 2.7 },
  { department: 'Facilities', category: 'Supplies', annual: 24000, pace: 0.95 },
  { department: 'Athletics', category: 'Equipment', annual: 42000, pace: 1.15 },
  { department: 'Athletics', category: 'Travel', annual: 38400, pace: 1.3 },
  { department: 'Athletics', category: 'Officials', annual: 20400, pace: 0.9 },
  { department: 'Athletics', category: 'Uniforms', annual: 16800, pace: 1.05 },
  { department: 'Athletics', category: 'Field maintenance', annual: 24000, pace: 0.7 },
  { department: 'Athletics', category: 'Supplies', annual: 7200, pace: 0.8 },
  { department: 'Library', category: 'Books', annual: 30000, pace: 1.1 },
  { department: 'Library', category: 'Databases', annual: 21600, pace: 1.0 },
  { department: 'Library', category: 'Periodicals', annual: 8400, pace: 0.95 },
  { department: 'Library', category: 'Programs', annual: 9600, pace: 0.7 },
  { department: 'Library', category: 'Furniture', annual: 12000, pace: 0.5 },
  { department: 'Library', category: 'Supplies', annual: 4800, pace: 1.2 },
];

const two = (n: number) => String(n).padStart(2, '0');
const jitter = (spread: number) => 1 + (random() - 0.5) * 2 * spread;

const dated = ['Department,Category,Month,Budget,Actual'];
const totals = new Map<string, { department: string; category: string; budget: number; actual: number }>();

for (const line of LINES) {
  const key = `${line.department}|${line.category}`;
  totals.set(key, { department: line.department, category: line.category, budget: 0, actual: 0 });
  // 2025-26 budget was a little lower; 2026-27 is the current year.
  for (let i = 0; i < 24; i++) {
    const year = 2025 + Math.floor((6 + i) / 12);
    const month = ((6 + i) % 12) + 1;
    const current = i >= 12;
    const budget = Math.round((line.annual * (current ? 1 : 0.94)) / 12);
    let actual = '';
    if (!current) {
      actual = String(Math.round(budget * 0.95 * jitter(0.25)));
    } else if (i < 17) {
      const value = Math.round(budget * line.pace * jitter(0.2));
      actual = String(value);
      totals.get(key)!.actual += value;
    }
    if (current) totals.get(key)!.budget += budget;
    dated.push(`${line.department},${line.category},${year}-${two(month)}-01,${budget},${actual}`);
  }
}

const snapshot = ['Department,Account,Budget,Actual'];
for (const t of totals.values()) snapshot.push(`${t.department},${t.category},${t.budget},${t.actual}`);

mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });
writeFileSync(new URL('../samples/budget-sample.csv', import.meta.url), dated.join('\n') + '\n');
writeFileSync(new URL('../samples/budget-snapshot-sample.csv', import.meta.url), snapshot.join('\n') + '\n');

const budget = [...totals.values()].reduce((s, t) => s + t.budget, 0);
const actual = [...totals.values()].reduce((s, t) => s + t.actual, 0);
console.log(`2026-27 budget ${budget}, spent ${actual}, ${((actual / budget) * 100).toFixed(1)}%`);
