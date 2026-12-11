/**
 * The rules the Illness Tracking template starts with, tried on wording a school nurse might
 * type. Every line here is made up. Where the rules get a wording wrong and cannot do better
 * (they do not understand "negative" or "not"), the test says so, so nobody is surprised later.
 */
import { describe, expect, it } from 'vitest';
import { applyMapping } from '../src/data/mapping';
import { createEngine } from '../src/engine/evaluate';
import { loadTemplate } from './support/questions';

const template = loadTemplate('illness-tracking');
const day = (month: number, date: number) => new Date(Date.UTC(2026, month - 1, date));

type Written = [date: Date, diagnosis: string, grade?: string | null, notification?: string | null];

/** An engine on rows typed here, as if they were the joined rows of a workbook. */
function engineOn(rows: Written[], settings?: Record<string, unknown>) {
  const table = { columns: ['Date notified', 'Diagnosis or symptoms', 'Grade', 'Notification email'], rows: rows.map(([date, diagnosis, grade = 'K', notification = 'No']) => [date, diagnosis, grade, notification]) };
  const data = applyMapping(template.fields, { dateNotified: 0, diagnosis: 1, grade: 2, notification: 3 }, table);
  return createEngine({ template, viewKey: 'monthly', data, settings });
}
const derivedFrom = (field: 'diagnosis' | 'grade' | 'notification', written: string, key: string) =>
  engineOn([[day(11, 2), field === 'diagnosis' ? written : 'Fever', field === 'grade' ? written : 'K', field === 'notification' ? written : 'No']]).rows[0][key];

describe('illness groups, on wording a nurse might type', () => {
  const group = (written: string) => derivedFrom('diagnosis', written, 'illness');

  it.each([
    ['Flu A', 'Flu'],
    ['Flu? No test.', 'Flu'],
    ['Fever (likely flu)', 'Flu'],
    ['influenza B', 'Flu'],
    ['Stomach flu', 'Stomach illness'], // not influenza, whatever it is called
    ['Vomiting, push fluids', 'Stomach illness'], // "flu" is not found inside "fluids"
    ['Flushed, fever', 'Fever'], // nor inside "flushed"
    ['GI bug', 'Stomach illness'],
    ['Threw up twice', 'Stomach illness'],
    ['Strep, vomiting', 'Strep'], // a named illness comes before a symptom
    ['Strep throat', 'Strep'],
    ['Sore throat', 'Cough and cold'],
    ['Scarlet fever', 'Strep'],
    ['COVID-19', 'COVID'],
    ['Covid, fever and cough', 'COVID'],
    ['Cold sore', 'Skin'], // not a cold
    ['Hand, foot and mouth', 'Skin'],
    ['HFMD', 'Skin'],
    ['Cold symptoms', 'Cough and cold'],
    ['Coughing at night', 'Cough and cold'],
    ['Temp 101', 'Fever'],
    ['Head lice', 'Lice'],
    ['Aspiration pneumonia-noninfectious', 'Not infectious'],
    ['Allergies', 'Not infectious'],
    ['Pink eye', 'Other or not stated'], // no group for it to start with; add a rule
    ['Sick', 'Other or not stated'],
    ['Not feeling well', 'Other or not stated'],
  ])('“%s” is %s', (written, expected) => {
    expect(group(written)).toBe(expected);
  });

  it('has nothing written under Other or not stated, not left empty', () => {
    expect(engineOn([[day(11, 2), '']]).rows[0].illness).toBe('Other or not stated');
  });

  // Known limits, stated in the help beside the rules: write what it turned out to be.
  it.each([
    ['Flu test negative, strep positive', 'Strep'], // right, because Strep is tried first
    ['Covid neg, strep +', 'COVID'], // wrong: the rules do not understand "neg"
    ['Fever, not flu', 'Flu'], // wrong: nor "not"
    ['Flu A, vomiting', 'Stomach illness'], // the price of reading "stomach flu" correctly
  ])('does not understand a negative: “%s” is %s', (written, expected) => {
    expect(group(written)).toBe(expected);
  });
});

describe('what counts as notified', () => {
  const notified = (written: string) => derivedFrom('notification', written, 'notified');

  it.each([
    ['Y', 'Yes'],
    ['Yes-11/9 K families', 'Yes'],
    ['Yes - not all families', 'Yes'],
    ['yes (no names)', 'Yes'],
    ['Yes, n/a for staff', 'Yes'],
    ['N', 'No'],
    ['No', 'No'],
    ['N/A', 'No'],
    ['Not yet', 'No'],
    ['Sent 11/9', 'Not stated'],
    ['Yep', 'Not stated'],
    ['', 'Not stated'],
  ])('“%s” is %s', (written, expected) => {
    expect(notified(written)).toBe(expected);
  });
});

describe('grades, divisions and staff', () => {
  it.each([
    ['K-staff', 'Staff', 'Staff', 'Lower School'],
    ['LS Staff', 'Staff', 'Staff', 'Lower School'],
    ['MS Staff', 'Staff', 'Staff', 'Middle School'],
    ['US-staff', 'Staff', 'Staff', 'Upper School'],
    ['Staff', 'Staff', 'Staff', 'No division given'],
    ['Teacher', 'Staff', 'Staff', 'No division given'],
    ['N/A', 'No grade given', 'Student', 'No division given'],
    ['5th ', 'Grade 5', 'Student', 'Lower School'],
    ['Grade 11', 'Grade 11', 'Student', 'Upper School'],
    ['JK', 'Junior Kindergarten', 'Student', 'Lower School'],
    ['Bridge class', 'Other', 'Student', 'Other'],
  ])('“%s” is %s, a %s entry, in %s', (written, grade, role, division) => {
    const row = engineOn([[day(11, 2), 'Fever', written]]).rows[0];
    expect([row.gradeName, row.role, row.division]).toEqual([grade, role, division]);
  });
});

describe('clusters form in a grade and nowhere else', () => {
  const three = (grade: string, diagnosis = 'Flu A'): Written[] => [
    [day(11, 2), diagnosis, grade],
    [day(11, 3), diagnosis, grade],
    [day(11, 4), diagnosis, grade],
  ];
  const clusters = (rows: Written[], settings?: Record<string, unknown>) => {
    const engine = engineOn(rows, settings);
    return engine.clusters('clusters', engine.period(Date.UTC(2026, 10, 15))).map((cluster) => cluster.groups.join(' · '));
  };

  it('finds three flu entries in one grade in three days', () => {
    expect(clusters(three('3rd'))).toEqual(['Flu · Grade 3']);
  });

  it('finds none among staff of different divisions, values no rule knows, or entries with no grade', () => {
    expect(clusters([[day(11, 2), 'Flu A', 'K-staff'], [day(11, 3), 'Flu A', 'MS Staff'], [day(11, 4), 'Flu A', 'US Staff']])).toEqual([]);
    expect(clusters([[day(11, 2), 'Flu A', 'Bridge class'], [day(11, 3), 'Flu A', 'Annex'], [day(11, 4), 'Flu A', 'Room B']])).toEqual([]);
    expect(clusters(three('N/A'))).toEqual([]);
    expect(clusters([[day(11, 2), 'Flu A', null], [day(11, 3), 'Flu A', null], [day(11, 4), 'Flu A', null]])).toEqual([]);
  });

  it('finds none under Not infectious or Other or not stated', () => {
    expect(clusters(three('3rd', 'Allergies'))).toEqual([]);
    expect(clusters(three('3rd', 'Sick'))).toEqual([]);
  });

  it('finds one for a value once it has a grade rule of its own', () => {
    const rows: Written[] = [[day(11, 2), 'Flu A', 'Bridge class'], [day(11, 3), 'Flu A', 'bridge class'], [day(11, 4), 'Flu A', 'Bridge Class']];
    expect(clusters(rows)).toEqual([]);
    const gradeRules = [{ label: 'Bridge class', keywords: ['bridge class'] }, ...(template.settings.find((s) => s.key === 'gradeRules')!.default as object[])];
    expect(clusters(rows, { gradeRules })).toEqual(['Flu · Bridge class']);
  });
});

describe('the template itself', () => {
  it('has no field a name, a note or symptom onset could be matched to', () => {
    expect(template.fields.map((field) => field.key)).toEqual(['dateNotified', 'diagnosis', 'grade', 'notification']);
    const words = JSON.stringify(template.fields).toLowerCase();
    for (const word of ['student', 'name', 'notes', 'onset']) expect(words).not.toContain(`"${word}`);
  });

  it('does not take a column called only "Date" or "Illness", so a summary tab is not read as entries', () => {
    const aliases = template.fields.flatMap((field) => field.aliases.map((alias) => alias.toLowerCase()));
    expect(aliases).not.toContain('date');
    expect(aliases).not.toContain('illness');
  });

  it('keeps the cluster rule to numbers it can use', () => {
    const setting = (key: string) => template.settings.find((s) => s.key === key)!;
    expect(setting('clusterSize')).toMatchObject({ min: 2, whole: true });
    expect(setting('clusterDays')).toMatchObject({ min: 1, whole: true });
  });
});
