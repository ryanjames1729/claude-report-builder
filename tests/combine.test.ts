import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_TABS, joinTabs, readFor } from '../src/data/combine';
import { applyMapping, autoMatch, missingRequired } from '../src/data/mapping';
import { largestSheet, parseCsvText, parseXlsx, type LoadedFile, type ParsedSheet } from '../src/data/parse';
import { validateTemplate, type Template } from '../src/templates/schema';
import { describeTabs } from '../src/ui/format';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const generic = JSON.parse(readFileSync(new URL('../templates/generic-spreadsheet.json', import.meta.url), 'utf8'));

/**
 * A stand-in for a report type that reads a workbook kept by hand: Any Spreadsheet, told about
 * a title line and a tab a month, with the names such a workbook uses for its columns. "Person"
 * is a field the user must match by hand, which joining tabs must never fill in.
 */
function template(options: { titleLine?: boolean; everyTab?: boolean } = { titleLine: true, everyTab: true }): Template {
  const raw = structuredClone(generic);
  Object.assign(raw, { id: 'month-tabs', name: 'Month tabs' }, options);
  raw.fields[0].aliases.push('date notified');
  raw.fields[1].aliases.push('diagnosis', 'diagnosis/symptoms');
  raw.fields.push(
    { key: 'grade', label: 'Grade', type: 'text', aliases: ['grade'] },
    { key: 'notified', label: 'Notification email', type: 'text', aliases: ['notification email?'] },
    { key: 'person', label: 'Person', type: 'text', matchByHand: true, aliases: ['student', 'student/staff'] },
  );
  const checked = validateTemplate(raw);
  if (!checked.ok) throw new Error(checked.problems.join('; '));
  return checked.template;
}

async function workbook(): Promise<LoadedFile> {
  const sheets = await parseXlsx(new Blob([readFileSync(fixture('made-up-month-tabs.xlsx'))]));
  return { fileName: 'made-up-month-tabs.xlsx', kind: 'xlsx', sheets, suggestedSheet: largestSheet(sheets), elapsedMs: 0 };
}

const sheet = (name: string, columns: string[], rows: ParsedSheet['rows']): ParsedSheet => ({ name, columns, rows });

describe('a workbook with a title line above its headings', () => {
  it('is read with the title as its headings unless the report type expects a title line', async () => {
    const file = await workbook();
    const august = file.sheets[0];
    // The ordinary reading: the title is taken for the one heading, and the headings for a row.
    expect(august.columns[0]).toBe('Made-up Illness Log 31/32');
    expect(august.rows[0][0]).toBe('Date Notified');
    expect(august.underTitle?.columns).toEqual(['Date Notified', 'Grade', 'Student', 'Diagnosis', 'Notification Email?', 'Notes']);
    expect(august.underTitle?.rows).toHaveLength(3);
  });

  it('keeps the ordinary reading of a sheet with no title line', async () => {
    const file = await workbook();
    const phones = file.sheets.find((s) => s.name === 'Phone list')!;
    expect(phones.underTitle).toBeUndefined();
    expect(phones.columns).toEqual(['Room', 'Extension']);
  });

  it('gives a report type that does not ask the very same file back', async () => {
    const file = await workbook();
    expect(readFor(template({}), file)).toBe(file);
  });

  it('reads each sheet under its title for a report type that expects one, without joining them', async () => {
    const read = readFor(template({ titleLine: true }), await workbook());
    expect(read.joined).toBeUndefined();
    expect(read.sheets.map((s) => s.name)).toEqual(['August', 'September', 'October', 'Phone list', 'Spare']);
    expect(read.sheets[1].columns).toEqual(['Date Notified', 'Grade', 'Student/Staff', 'Diagnosis/Symptoms', 'Symptom Onset', 'Notification Email?', 'Notes']);
    // An empty row in the middle of a tab is dropped, as everywhere.
    expect(read.sheets[1].rows).toHaveLength(4);
    // A tab with a title and headings and nothing under them has columns and no rows.
    expect(read.sheets[2].rows).toHaveLength(0);
    expect(read.sheets[2].columns[0]).toBe('Date Notified');
    expect(read.sheets[read.suggestedSheet].name).toBe('September');
  });
});

describe('joining the tabs of a workbook', () => {
  it('reads every tab that has the columns as one set of rows, and says what it left out', async () => {
    const t = template();
    const read = readFor(t, await workbook());

    expect(read.joined).toEqual({
      used: [
        { name: 'August', rows: 3 },
        { name: 'September', rows: 4 },
      ],
      leftOut: [
        { name: 'October', why: 'noRows' },
        { name: 'Phone list', why: 'noColumns', missing: ['Date', 'Category'] },
        { name: 'Spare', why: 'noRows' },
      ],
    });
    // The joined rows are all that is offered: a tab as it is would bring its name and notes columns with it.
    expect(read.suggestedSheet).toBe(0);
    expect(read.sheets.map((s) => s.name)).toEqual([ALL_TABS]);

    const joined = read.sheets[0];
    // One column for each field found, under the field's own name. No name, no notes, no onset.
    expect(joined.columns).toEqual(['Date', 'Category', 'Grade', 'Notification email']);
    expect(joined.rows).toHaveLength(7);
    // August calls it "Diagnosis" and September "Diagnosis/Symptoms": both land in the same column.
    // The workbook reader takes the space off the end of "lice " and "No ".
    expect(joined.rows.map((row) => row[1])).toEqual(['fever', 'lice', 'Cough', 'Flu A', 'Flu A', 'Strep', 'Fever']);
    expect(joined.rows.map((row) => row[3])).toEqual(['N', 'Y', 'N/A', 'No', 'Yes-9/3', 'No', 'No']);
    expect(joined.rows[0][0]).toEqual(new Date(Date.UTC(2031, 7, 26)));
    expect(JSON.stringify(joined)).not.toMatch(/Example Person|made-up note|Unknown/);
  });

  it('gives a table the data step matches with nothing left to fix', async () => {
    const t = template();
    const joined = readFor(t, await workbook()).sheets[0];
    const mapping = autoMatch(t.fields, joined.columns);
    expect(missingRequired(t.fields, mapping)).toEqual([]);
    expect(mapping).toMatchObject({ date: 0, category: 1, grade: 2, notified: 3, person: null });
    const mapped = applyMapping(t.fields, mapping, joined);
    expect(mapped.fieldKeys).toEqual(['date', 'category', 'grade', 'notified']);
    expect(mapped.rows).toHaveLength(7);
    expect(mapped.issues.date).toEqual({ filled: 7, unreadable: 0 });
  });

  it('leaves a field empty on a tab that lacks its column', () => {
    const { fields } = template();
    const joined = joinTabs(fields, [
      sheet('One', ['Date', 'Category'], [['2031-01-05', 'a']]),
      sheet('Two', ['Grade', 'Category', 'Date'], [['3rd', 'b', '2031-02-05']]),
    ])!;
    expect(joined.sheet.columns).toEqual(['Date', 'Category', 'Grade']);
    expect(joined.sheet.rows).toEqual([
      ['2031-01-05', 'a', null],
      ['2031-02-05', 'b', '3rd'],
    ]);
  });

  it('joins nothing when no tab has the columns', () => {
    const { fields } = template();
    expect(joinTabs(fields, [sheet('One', ['Room', 'Extension'], [['Clinic', 101]]), sheet('Two', [], [])])).toBeUndefined();
  });

  it('offers the tabs as they are only when none has the columns, so they can be matched by hand', async () => {
    const t = template();
    const file = await workbook();
    const other: LoadedFile = { ...file, sheets: file.sheets.filter((s) => s.name === 'Phone list' || s.name === 'Spare') };
    expect(readFor(t, other).joined).toBeUndefined();
    expect(readFor(t, other).sheets.map((s) => s.name)).toEqual(['Phone list', 'Spare']);
  });

  it('reads a workbook of one tab the same way: the report\'s own columns and nothing else', async () => {
    const t = template();
    const file = await workbook();
    const read = readFor(t, { ...file, sheets: [file.sheets[1]] });
    expect(read.joined).toEqual({ used: [{ name: 'September', rows: 4 }], leftOut: [] });
    expect(read.sheets).toHaveLength(1);
    expect(read.sheets[0].columns).toEqual(['Date', 'Category', 'Grade', 'Notification email']);
    expect(read.sheets[0].rows).toHaveLength(4);
    expect(JSON.stringify(read.sheets)).not.toMatch(/Example Person|made-up note|Student|Notes/);
  });

  it('reads a CSV of the same list the same way', () => {
    const t = template();
    const csv = parseCsvText('Made-up Illness Log\nDate Notified,Grade,Student,Diagnosis,Notes\n2031-08-26,K,Example Person One,fever,made-up note one\n2031-08-27,2nd,Example Person Two,lice,\n');
    const file: LoadedFile = { fileName: 'log.csv', kind: 'csv', sheets: [{ name: 'log.csv', ...csv }], suggestedSheet: 0, elapsedMs: 0 };
    const read = readFor(t, file);
    expect(read.sheets).toHaveLength(1);
    expect(read.sheets[0].columns).toEqual(['Date', 'Category', 'Grade']);
    expect(read.sheets[0].rows).toHaveLength(2);
    expect(JSON.stringify(read.sheets)).not.toMatch(/Example Person|made-up note|Student|Notes/);
  });

  it('still joins when only one tab has rows so far, as at the start of a year', async () => {
    const t = template();
    const file = await workbook();
    const early: LoadedFile = { ...file, sheets: file.sheets.filter((s) => s.name === 'August' || s.name === 'October') };
    const read = readFor(t, early);
    expect(read.joined?.used).toEqual([{ name: 'August', rows: 3 }]);
    expect(read.sheets[0].rows).toHaveLength(3);
  });
});

describe('what the data step says about the tabs', () => {
  it('names the tabs read and why each of the others was left out', async () => {
    const said = describeTabs(readFor(template(), await workbook()).joined!);
    expect(said.read).toBe('Read 2 tabs as one set of rows: August and September.');
    expect(said.leftOut).toEqual(['October and Spare have no rows yet.', 'Phone list has no column for Date and Category.']);
  });

  it('says so plainly when one tab was read and nothing left out', () => {
    expect(describeTabs({ used: [{ name: 'August', rows: 3 }], leftOut: [] })).toEqual({ read: 'Read 1 tab: August.', leftOut: [] });
    expect(describeTabs({ used: [{ name: 'August', rows: 3 }], leftOut: [{ name: 'May', why: 'noRows' }] }).leftOut).toEqual(['May has no rows yet.']);
  });
});
