/**
 * Writes a made-up illness tracking workbook, kept the way a school nurse might keep one by
 * hand: a tab for each month, a title line above the headings, and headings that changed after
 * the first month. Everything here is invented: the people, the grades, the illnesses, the notes.
 * Same output every run.
 *
 *   node scripts/make-illness-sample.ts
 *
 * samples/illness-tracking-sample.xlsx   61 entries from 19 August to 10 December 2026.
 *
 * What the rows are built to show:
 *   - November is the busiest month, with 24 entries.
 *   - A cluster: four flu entries in 2nd grade from 9 to 13 November, three of them covered by
 *     a notification. Another in October: three stomach entries in kindergarten in three days.
 *   - A near miss: three strep entries in 5th grade on 3, 6 and 11 November, nine days from
 *     first to last, so not a cluster under "3 within 7 days" and one under "3 within 10".
 *   - "Bridge class" is a grade value no rule knows, and "Tummy ache" a diagnosis none does.
 *   - Every row has a name ("Example Person ...") and some have a note ("Made-up note ...").
 *     The report must never show either.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';

const TITLE = 'Made-up Illness Tracking 26/27';
const YEAR = 2026;

/** Day of the month, grade as written, diagnosis as written, notification as written, days from onset to notified (or a word), note. */
type Entry = [day: number, grade: string, diagnosis: string, notification: string | null, onset?: number | string, note?: string];

const MONTHS: { name: string; month: number; entries: (Entry | null)[] }[] = [
  {
    name: 'August',
    month: 8,
    entries: [
      [19, 'K', 'Fever', 'No'],
      [21, '3rd', 'Head lice', 'Y', undefined, 'Made-up note: checked again on Monday'],
      [24, '7th', 'COVID', 'No'],
      [26, 'MS Staff', 'Covid positive', 'N/A'],
      [28, '1st ', 'Stomach bug', 'N'],
    ],
  },
  {
    name: 'September',
    month: 9,
    entries: [
      [1, '2nd', 'Strep throat', 'No', 1],
      [3, 'PK', 'Fever', 'No', 0],
      [8, '5th', 'Cold symptoms', 'N', 2],
      [9, 'K', 'Impetigo', 'Yes-9/10', 1, 'Made-up note: back after 24 hours of treatment'],
      [14, '9th', 'COVID', 'No', 'Unknown'],
      [15, '10th', 'Sore throat', null, 1],
      [17, '4th', 'lice ', 'Y'],
      [21, 'JK', 'Vomiting', 'No', 0],
      [24, 'Bridge class', 'Cough', 'No', 3],
      [29, '6th', 'Sprained ankle - not infectious', 'N/A'],
    ],
  },
  {
    name: 'October',
    month: 10,
    entries: [
      [1, '8th', 'Flu A', 'No', 1],
      [5, '3rd', 'Fever', 'No', 0],
      [6, '11th', 'Not feeling well', 'No', 'Unknown'],
      [8, '1st', 'Strep positive', 'No', 2],
      null,
      [13, 'K', 'Vomiting', 'Yes 10/15 K families', 0],
      [14, 'K', 'Stomach bug', 'Yes 10/15 K families', 1],
      [15, 'K', 'Vomiting and diarrhea', 'Yes 10/15 K families', 0, 'Made-up note: third in the same room'],
      [15, 'K-staff', 'Vomiting', 'N/A', 0],
      [19, '12th', 'COVID', 'No', 2],
      [20, '2nd', 'Cough', 'N', 4],
      [22, '4th', 'Rash', 'No', 1],
      [26, 'US Staff', 'Flu B', 'N/A', 1],
      [27, '5th', 'Fever 101', 'No', 0],
      [29, '7th', 'Pink eye', 'No', 1],
    ],
  },
  {
    name: 'November',
    month: 11,
    entries: [
      [2, '6th', 'Flu A', 'No', 1],
      [3, '5th', 'Strep throat', 'No', 2],
      [4, 'K', 'Fever', 'No', 0],
      [5, '3rd', 'Tummy ache', 'No', 0],
      [6, '5th ', 'Strep positive', 'No', 1],
      [6, 'PK', 'Cold symptoms', 'N', 2],
      [9, '2nd', 'Flu A', 'Yes-11/12 2nd grade families', 1],
      [10, '2nd', 'Fever (likely flu)', 'Yes-11/12 2nd grade families', 1, 'Made-up note: no test done'],
      [10, '8th', 'COVID', 'No', 2],
      [11, '2nd ', 'Influenza A', 'Yes-11/12 2nd grade families', 0],
      [11, '5th', 'Strep', 'No', 1],
      [12, 'MS Staff', 'Flu A', 'N/A', 1],
      [13, '2nd', 'Flu-fever', 'No', 'Unknown', 'Made-up note: told after the email went out'],
      [13, '1st', 'Head lice', 'Y'],
      [16, '4th', 'Tummy ache', 'No', 0],
      [17, '9th', 'Flu A', 'No', 2],
      [18, 'Bridge class', 'Fever', 'No', 0],
      [19, '7th', 'Sore throat', 'No', 1],
      [20, 'Staff', 'Cough', 'N/A', 3],
      [23, '3rd', 'Flu B', 'No', 1],
      [24, 'K', 'Vomiting', 'No', 0],
      [24, '10th', 'Asthma flare (not infectious)', 'N/A'],
      [30, '1st', 'Unknown', null],
      [30, '6th', 'Fever', 'No', 0],
    ],
  },
  {
    name: 'December',
    month: 12,
    entries: [
      [1, '4th', 'Strep throat', 'No', 1],
      [2, 'K', 'Fever', 'No', 0],
      [3, '11th', 'COVID', 'No', 2],
      [4, '2nd', 'Cough', 'N', 3],
      [7, '7th', 'Flu A', 'No', 1],
      [8, '7th', 'Flu A', 'Y', 1],
      [9, '3rd', 'Head lice', 'Yes-12/9'],
      [10, 'LS Staff', 'Cold symptoms', 'N/A', 2, 'Made-up note: working from home'],
    ],
  },
  // Set up for the month ahead: a title and headings, nothing under them yet.
  { name: 'January', month: 1, entries: [] },
];

/** The first tab was set up before the onset column was added, and names two columns differently. */
const FIRST_HEADINGS = ['Date Notified', 'Grade', 'Student', 'Diagnosis', 'Notification Email?', 'Notes'];
const LATER_HEADINGS = ['Date Notified', 'Grade', 'Student/Staff ', 'Diagnosis/Symptoms', 'Symptom Onset', 'Notification Email?', 'Notes'];

type Cell = string | Date | null;

/** Days since 30 December 1899, which is how a workbook stores a date. */
const serial = (date: Date) => Math.round(date.getTime() / 86_400_000) + 25569;
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const column = (index: number) => String.fromCharCode(65 + index);

function sheetXml(rows: Cell[][], mergeTitleAcross: number): string {
  const body = rows
    .map((cells, r) => {
      const filled = cells
        .map((cell, c) => {
          const ref = `${column(c)}${r + 1}`;
          if (cell === null) return '';
          if (cell instanceof Date) return `<c r="${ref}" s="1"><v>${serial(cell)}</v></c>`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${filled}</row>`;
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="7" width="24" customWidth="1"/></cols>' +
    `<sheetData>${body}</sheetData>` +
    `<mergeCells count="1"><mergeCell ref="A1:${column(mergeTitleAcross - 1)}1"/></mergeCells>` +
    '</worksheet>'
  );
}

let person = 0;
const tabs = MONTHS.map(({ name, month, entries }, at) => {
  const first = at === 0;
  const headings = first ? FIRST_HEADINGS : LATER_HEADINGS;
  const year = month >= 8 ? YEAR : YEAR + 1;
  const rows: Cell[][] = [[TITLE], headings];
  for (const entry of entries) {
    if (entry === null) {
      rows.push(headings.map(() => null));
      continue;
    }
    const [day, grade, diagnosis, notification, onset, note] = entry;
    const notified = new Date(Date.UTC(year, month - 1, day));
    person += 1;
    const who = `Example Person ${person}`;
    const began: Cell = typeof onset === 'number' ? new Date(notified.getTime() - onset * 86_400_000) : (onset ?? null);
    rows.push(first ? [notified, grade, who, diagnosis, notification, note ?? null] : [notified, grade, who, diagnosis, began, notification, note ?? null]);
  }
  return { name, xml: sheetXml(rows, headings.length) };
});

const xml = (body: string) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body);
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const files: Record<string, Uint8Array> = {
  '[Content_Types].xml': xml(
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      tabs.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '</Types>',
  ),
  '_rels/.rels': xml(`<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
  'xl/workbook.xml': xml(
    `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>` +
      tabs.map((tab, i) => `<sheet name="${escape(tab.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets></workbook>',
  ),
  'xl/_rels/workbook.xml.rels': xml(
    `<Relationships xmlns="${RELS}">` +
      tabs.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${tabs.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/>` +
      '</Relationships>',
  ),
  // Two cell styles: plain, and a date (number format 14 is the workbook's short date).
  'xl/styles.xml': xml(
    `<styleSheet xmlns="${MAIN}">` +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '</styleSheet>',
  ),
};
tabs.forEach((tab, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(tab.xml)));

mkdirSync('samples', { recursive: true });
// A fixed time on every part, so the file is the same bytes on every run.
writeFileSync('samples/illness-tracking-sample.xlsx', zipSync(files, { mtime: new Date(2026, 0, 1) }));
console.log(`samples/illness-tracking-sample.xlsx: ${tabs.length} tabs, ${person} entries`);
