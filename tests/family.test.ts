import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCsvText } from '../src/data/parse';
import { choicesOf, familyOf, reads, recognise, viewsAcross } from '../src/templates/family';
import { buildRegistry } from '../src/templates/registry';

const folder = new URL('../templates/', import.meta.url);
const files: Record<string, unknown> = {};
for (const name of readdirSync(folder).filter((n) => n.endsWith('.json'))) {
  files[name] = JSON.parse(readFileSync(new URL(name, folder), 'utf8'));
}
const registry = buildRegistry(files);
const byId = (id: string) => registry.templates.find((t) => t.id === id)!;
const daily = byId('daily-attendance');
const absences = byId('division-attendance');
const summary = byId('attendance-summary');
const attendance = familyOf(registry.templates, daily);

const columnsOf = (sample: string) =>
  parseCsvText(readFileSync(new URL(`../samples/${sample}`, import.meta.url), 'utf8')).columns;

describe('families of report types', () => {
  it('loads every bundled template', () => {
    expect(registry.rejected).toEqual([]);
  });

  it('puts the three attendance report types in one family, daily records first', () => {
    expect(attendance.map((t) => t.id)).toEqual(['daily-attendance', 'division-attendance', 'attendance-summary']);
    expect(familyOf(registry.templates, summary)).toEqual(attendance);
  });

  it('leaves a report type with no family on its own', () => {
    const tickets = byId('it-tickets');
    expect(familyOf(registry.templates, tickets)).toEqual([tickets]);
  });

  it('offers a family as one choice on step 1', () => {
    const choices = choicesOf(registry.templates);
    expect(choices.map((c) => c.name)).toEqual(
      [...choices.map((c) => c.name)].sort((a, b) => a.localeCompare(b)),
    );
    const names = choices.map((c) => c.name);
    expect(names).toContain('Attendance');
    for (const member of attendance) expect(names).not.toContain(member.name);
    expect(choices).toHaveLength(registry.templates.length - 2);
    const choice = choices.find((c) => c.name === 'Attendance')!;
    expect(choice.members).toEqual(attendance);
    expect(choice.description).toBe(daily.family!.description);
    // Every other choice is one report type under its own name.
    for (const other of choices.filter((c) => c !== choice)) {
      expect(other.members).toHaveLength(1);
      expect(other.name).toBe(other.members[0].name);
    }
  });

  it('offers every period any member has', () => {
    expect(viewsAcross(attendance)).toEqual(['monthly', 'quarterly', 'annual']);
    expect(viewsAcross([summary])).toEqual(['monthly']);
  });
});

describe('recognising an attendance file from its columns', () => {
  const samples = [
    { file: 'attendance-daily-sample.csv', template: daily },
    { file: 'attendance-absences-sample.csv', template: absences },
    { file: 'attendance-summary-sample.csv', template: summary },
  ];

  for (const { file, template } of samples) {
    it(`reads ${file} as ${template.name}, whichever was chosen before`, () => {
      const columns = columnsOf(file);
      for (const current of [undefined, ...attendance]) {
        expect(recognise(attendance, columns, current)?.id).toBe(template.id);
      }
      // No other member could read it, so the choice is not a matter of order.
      expect(attendance.filter((member) => reads(member, columns))).toEqual([template]);
    });
  }

  it('does not depend on the order or case of the columns', () => {
    const columns = columnsOf('attendance-daily-sample.csv').map((c) => c.toUpperCase()).reverse();
    expect(recognise(attendance, columns, summary)?.id).toBe('daily-attendance');
  });

  it('keeps the current choice when a file matches nothing', () => {
    const columns = ['Invoice', 'Supplier', 'Amount'];
    for (const current of attendance) expect(recognise(attendance, columns, current)?.id).toBe(current.id);
    expect(recognise(attendance, columns)?.id).toBe('daily-attendance');
  });

  it('does not guess from a column or two that happen to share a name', () => {
    // A budget file has a date and a category, which is half of what a list of absences needs.
    const columns = columnsOf('budget-sample.csv');
    for (const current of attendance) expect(recognise(attendance, columns, current)?.id).toBe(current.id);
  });

  it('offers a member that is one required column short', () => {
    // A list of absences with its grade column renamed: only that one column is left to match by hand.
    const columns = ['Last Name', 'First Name', 'Homeroom', 'Date', 'Excuse Category'];
    expect(reads(absences, columns)).toBe(false);
    expect(recognise(attendance, columns, daily)?.id).toBe('division-attendance');
  });

  it('prefers a complete match to a closer partial one', () => {
    // Daily records with a grade column added still have no last name or absence type.
    const columns = [...columnsOf('attendance-daily-sample.csv'), 'Grade Level'];
    expect(recognise(attendance, columns, absences)?.id).toBe('daily-attendance');
  });

  it('gives the same answer whatever was chosen before when two members could read a file', () => {
    // Student ID, date, grade and a status column are enough for both the daily records and the list of absences.
    const columns = ['Student ID', 'Date', 'Grade Level', 'Status'];
    expect(attendance.filter((member) => reads(member, columns)).map((t) => t.id)).toEqual([
      'daily-attendance',
      'division-attendance',
    ]);
    const answers = [undefined, ...attendance].map((current) => recognise(attendance, columns, current)?.id);
    expect(new Set(answers).size).toBe(1);
  });

  it('has nothing to choose from an empty list', () => {
    expect(recognise([], ['Date'])).toBeUndefined();
  });
});
