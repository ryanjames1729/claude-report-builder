/**
 * Checks the Illness Tracking report against a count made by hand.
 *
 * The test opens the made-up nurse's workbook itself, tab by tab, and counts the way a person
 * would with filters in Excel: which entries are in November, how many are students or staff,
 * how many are each illness, grade and division, and how many were covered by a notification.
 * The lists that say "this written grade is Grade 5 in the Lower School" are written out below
 * by hand, only for the values this workbook actually holds. None of the report's own counting
 * or rules is used to make the hand count, so if the two agree it is not by accident.
 */
import { readFileSync } from 'node:fs';
import readXlsxFile from 'read-excel-file/node';
import { beforeAll, describe, expect, it } from 'vitest';
import { ILLNESS_SAMPLE, illnessEngine } from './support/illness';
import type { Engine } from '../src/engine/evaluate';

// ---- The judgement calls, written out by hand ----

/** Each grade as written in the workbook, and the grade it means. */
const GRADE_OF: Record<string, string> = {
  K: 'Kindergarten',
  PK: 'Pre-K',
  JK: 'Junior Kindergarten',
  '1st': 'Grade 1',
  '2nd': 'Grade 2',
  '3rd': 'Grade 3',
  '4th': 'Grade 4',
  '5th': 'Grade 5',
  '6th': 'Grade 6',
  '7th': 'Grade 7',
  '8th': 'Grade 8',
  '9th': 'Grade 9',
  '10th': 'Grade 10',
  '11th': 'Grade 11',
  '12th': 'Grade 12',
  Staff: 'Staff',
  'MS Staff': 'Staff',
  'US Staff': 'Staff',
  'LS Staff': 'Staff',
  'K-staff': 'Staff', // "staff" wins over the K, as the report's rules say
  'Bridge class': 'Other', // nobody's list has this one
};

/** Which division each grade is in. */
const DIVISION_OF: Record<string, string> = {
  'Pre-K': 'Lower School',
  'Junior Kindergarten': 'Lower School',
  Kindergarten: 'Lower School',
  'Grade 1': 'Lower School',
  'Grade 2': 'Lower School',
  'Grade 3': 'Lower School',
  'Grade 4': 'Lower School',
  'Grade 5': 'Lower School',
  'Grade 6': 'Middle School',
  'Grade 7': 'Middle School',
  'Grade 8': 'Middle School',
  'Grade 9': 'Upper School',
  'Grade 10': 'Upper School',
  'Grade 11': 'Upper School',
  'Grade 12': 'Upper School',
  Other: 'Other',
};
// Staff are not in a division, except that the report's rules read the "MS" in "MS Staff" first
// and so put that entry in the Middle School. That is how the rules are written, so it is followed here.
const DIVISION_OF_WRITTEN: Record<string, string> = { 'MS Staff': 'Middle School' };

/** Each diagnosis as written, and the illness group it belongs to. */
const ILLNESS_OF: Record<string, string> = {
  Fever: 'Fever',
  'Fever 101': 'Fever',
  'Fever (likely flu)': 'Flu', // flu is named, so it is flu and not just a fever
  'Flu-fever': 'Flu',
  'Flu A': 'Flu',
  'Flu B': 'Flu',
  'Influenza A': 'Flu',
  'Strep throat': 'Strep',
  'Strep positive': 'Strep',
  Strep: 'Strep',
  COVID: 'COVID',
  'Covid positive': 'COVID',
  'Head lice': 'Lice',
  'lice ': 'Lice',
  Vomiting: 'Stomach illness',
  'Vomiting and diarrhea': 'Stomach illness',
  'Stomach bug': 'Stomach illness',
  'Cold symptoms': 'Cough and cold',
  'Sore throat': 'Cough and cold', // not strep, only a sore throat
  Cough: 'Cough and cold',
  Impetigo: 'Skin',
  Rash: 'Skin',
  'Asthma flare (not infectious)': 'Not infectious',
  'Sprained ankle - not infectious': 'Not infectious',
  'Tummy ache': 'Other or not stated',
  Unknown: 'Other or not stated',
  'Not feeling well': 'Other or not stated',
  'Pink eye': 'Other or not stated',
};

/** A notification counts as yes when it starts with Y; N, No, N/A and an empty cell do not. */
const isYes = (written: string) => /^y/i.test(written.trim());

// ---- Reading the workbook, one tab at a time ----

interface Entry {
  date: Date;
  grade: string;
  diagnosis: string;
  notification: string;
}

const text = (cell: unknown) => (cell === null || cell === undefined ? '' : String(cell));

/** Every tab's entries, by tab name. Row 1 is a title, row 2 the headings; rows without a date are skipped. */
async function readTabs(): Promise<Map<string, Entry[]>> {
  const sheets = await readXlsxFile(readFileSync(ILLNESS_SAMPLE));
  const tabs = new Map<string, Entry[]>();
  for (const { sheet, data } of sheets) {
    const headings = (data[1] ?? []).map((cell) => text(cell).trim().toLowerCase());
    // Headings differ from tab to tab, so find each column by its own wording on this tab.
    const find = (...names: string[]) => headings.findIndex((heading) => names.includes(heading));
    const at = {
      date: find('date notified'),
      grade: find('grade'),
      diagnosis: find('diagnosis', 'diagnosis/symptoms'),
      notification: find('notification email?'),
    };
    const entries: Entry[] = [];
    for (const row of data.slice(2)) {
      const date = row[at.date];
      if (!(date instanceof Date)) continue;
      entries.push({ date, grade: text(row[at.grade]).trim(), diagnosis: text(row[at.diagnosis]).trim(), notification: text(row[at.notification]) });
    }
    tabs.set(sheet, entries);
  }
  return tabs;
}

/** How many entries have each label, with labels in any order. */
function tally<T>(items: T[], label: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[label(item)] = (counts[label(item)] ?? 0) + 1;
  return counts;
}

const lookup = (table: Record<string, string>, key: string, what: string) => {
  // Table keys are written trimmed; the workbook has the odd stray space.
  const found = table[key.trim()] ?? table[key];
  if (found === undefined) throw new Error(`No hand-made entry for ${what} "${key}"`);
  return found;
};
const gradeOf = (entry: Entry) => lookup(GRADE_OF, entry.grade, 'grade');
const illnessOf = (entry: Entry) => lookup(ILLNESS_OF, entry.diagnosis, 'diagnosis');
const divisionOf = (entry: Entry) => DIVISION_OF_WRITTEN[entry.grade] ?? (gradeOf(entry) === 'Staff' ? 'No division given' : lookup(DIVISION_OF, gradeOf(entry), 'grade'));

/** What the engine gives for a breakdown, as plain counts by name. */
function engineCounts(engine: Engine, metric: string, period: ReturnType<Engine['period']>, field: string) {
  const counts: Record<string, number> = {};
  for (const { name, result } of engine.breakdown(metric, period, field)) if (result.value) counts[name] = result.value;
  return counts;
}

let tabs: Map<string, Entry[]>;
let engine: Engine;
let november: Entry[];

beforeAll(async () => {
  tabs = await readTabs();
  engine = await illnessEngine();
  november = tabs.get('November') ?? [];
});

describe('Illness Tracking against a hand count of the workbook', () => {
  it('has the entries the sample is built with, and November is the busiest month', () => {
    const perTab = Object.fromEntries([...tabs].map(([name, entries]) => [name, entries.length]));
    expect(perTab).toEqual({ August: 5, September: 10, October: 14, November: 24, December: 8, January: 0 });
    const busiest = Object.entries(perTab).sort((a, b) => b[1] - a[1])[0][0];
    expect(busiest).toBe('November');
    const all = [...tabs.values()].flat();
    expect(all).toHaveLength(61);
    expect(engine.rows.length).toBe(61);
  });

  it('counts entries, students and staff for November', () => {
    const november2026 = engine.period(Date.UTC(2026, 10, 15));
    const staff = november.filter((entry) => gradeOf(entry) === 'Staff').length;
    const students = november.length - staff;
    expect(engine.value('entries', november2026).value).toBe(november.length);
    expect(engine.value('studentEntries', november2026).value).toBe(students);
    expect(engine.value('staffEntries', november2026).value).toBe(staff);
    expect(november.length).toBe(24);
    expect(staff).toBe(2);
  });

  it('counts each illness group, with no group more or less', () => {
    const november2026 = engine.period(Date.UTC(2026, 10, 15));
    expect(engineCounts(engine, 'entries', november2026, 'illness')).toEqual(tally(november, illnessOf));
  });

  it('counts each grade and each division', () => {
    const november2026 = engine.period(Date.UTC(2026, 10, 15));
    expect(engineCounts(engine, 'entries', november2026, 'gradeName')).toEqual(tally(november, gradeOf));
    expect(engineCounts(engine, 'entries', november2026, 'division')).toEqual(tally(november, divisionOf));
  });

  it('counts the entries covered by a notification, and their share', () => {
    const november2026 = engine.period(Date.UTC(2026, 10, 15));
    const covered = november.filter((entry) => isYes(entry.notification)).length;
    expect(engine.value('notifiedEntries', november2026).value).toBe(covered);
    expect(engine.value('notifiedShare', november2026).value).toBeCloseTo(covered / november.length, 10);
    expect(covered).toBe(4);
  });

  it('compares November with October, whose entries are counted from October\'s own tab', () => {
    const october = engine.period(Date.UTC(2026, 9, 15));
    expect(engine.value('entries', october).value).toBe(tabs.get('October')?.length);
  });

  it('has one cluster in November: flu in Grade 2, four entries', () => {
    const clusters = engine.clusters('clusters', engine.period(Date.UTC(2026, 10, 15)));
    expect(clusters).toHaveLength(1);
    expect(clusters[0].groups).toEqual(['Flu', 'Grade 2']);
    expect(clusters[0].rows).toHaveLength(4);
  });

  it('holds no name and no note on any row it keeps', () => {
    expect(JSON.stringify(engine.rows)).not.toMatch(/Example Person|Made-up note/);
    const allowed = ['dateNotified', 'diagnosis', 'grade', 'notification', 'illness', 'gradeName', 'role', 'division', 'notified'].sort();
    for (const row of engine.rows) expect(Object.keys(row).sort()).toEqual(allowed);
  });
});
