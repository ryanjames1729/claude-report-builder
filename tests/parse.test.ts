import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectKind, largestSheet, nameColumns, parseCsvText, parseXlsx, tableUnderTitle, toTable } from '../src/data/parse';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

describe('detectKind', () => {
  it('recognises CSV and Excel by extension, whatever the case', () => {
    expect(detectKind('export.CSV')).toBe('csv');
    expect(detectKind('Tickets 2027.xlsx')).toBe('xlsx');
    expect(detectKind('old.xls')).toBe('unsupported');
    expect(detectKind('report.pdf')).toBe('unsupported');
  });
});

describe('nameColumns', () => {
  it('trims, fills blanks and numbers repeats', () => {
    expect(nameColumns([' ID ', '', 'Status', 'Status', null, 'Status'])).toEqual([
      'ID',
      'Column 2',
      'Status',
      'Status (2)',
      'Column 5',
      'Status (3)',
    ]);
  });
});

describe('toTable', () => {
  it('drops empty rows and trailing empty columns, and squares off ragged rows', () => {
    const table = toTable(
      [
        ['a', 'b', '', ''],
        ['1', '2', '', ''],
        ['', '', '', ''],
        ['3'],
      ],
      (cell) => (cell === undefined || cell === '' ? null : String(cell)),
    );
    expect(table.columns).toEqual(['a', 'b']);
    expect(table.rows).toEqual([
      ['1', '2'],
      ['3', null],
    ]);
  });

  it('returns an empty table for an empty file', () => {
    expect(toTable([], String)).toEqual({ columns: [], rows: [] });
    expect(toTable([['', '']], String)).toEqual({ columns: [], rows: [] });
  });
});

describe('parseCsvText', () => {
  const table = parseCsvText(readFileSync(fixture('made-up-tickets.csv'), 'utf8'));

  it('strips the byte-order mark and numbers the repeated header', () => {
    expect(table.columns).toEqual(['Ticket ID', 'Subject', 'Message', 'Created At', 'Status', 'Tags', 'Status (2)']);
  });

  it('keeps one row per ticket even when a message spans several lines', () => {
    expect(table.rows).toHaveLength(4);
    expect(table.rows[0][2]).toBe('The projector will not turn on.\nTried the remote, "no signal".\n\nThanks');
  });

  it('keeps commas inside quotes and turns blanks into empty cells', () => {
    expect(table.rows[3][1]).toBe('Laptop, slow');
    expect(table.rows[2][2]).toBeNull();
    expect(table.rows[2][5]).toBeNull();
  });
});

describe('tableUnderTitle', () => {
  const keep = (cell: unknown) => (cell === undefined || cell === '' ? null : (cell as string | number));

  it('reads the line under a title as the headings', () => {
    const table = tableUnderTitle([[], ['Log 31/32', null, null], ['Date', 'Grade', ''], ['1 May', 'K', null], [], ['2 May', '1st']], keep);
    expect(table).toEqual({ columns: ['Date', 'Grade'], rows: [['1 May', 'K'], ['2 May', '1st']] });
  });

  it('skips empty lines between the title and the headings', () => {
    expect(tableUnderTitle([['Log'], [], ['', ' '], ['Date', 'Grade'], ['1 May', 'K']], keep)?.columns).toEqual(['Date', 'Grade']);
  });

  it('gives headings and no rows for a tab that is set up and not yet filled in', () => {
    expect(tableUnderTitle([['Log'], ['Date', 'Grade']], keep)).toEqual({ columns: ['Date', 'Grade'], rows: [] });
  });

  it('does not take a sheet with no title line for one', () => {
    // Headings in the first filled row.
    expect(tableUnderTitle([['Date', 'Grade'], ['1 May', 'K']], keep)).toBeUndefined();
    // One column: every row has one filled cell, so the first is a heading, not a title.
    expect(tableUnderTitle([['Name'], ['Ada'], ['Bo']], keep)).toBeUndefined();
    // A title with nothing under it, and a sheet with nothing in it.
    expect(tableUnderTitle([['Log 31/32']], keep)).toBeUndefined();
    expect(tableUnderTitle([[], [null, '']], keep)).toBeUndefined();
  });

  it('is found in a CSV too, beside the ordinary reading', () => {
    const table = parseCsvText('Log 31/32,,\nDate,Grade,Diagnosis\n2031-05-01,K,Fever\n');
    expect(table.columns[0]).toBe('Log 31/32');
    expect(table.underTitle).toEqual({ columns: ['Date', 'Grade', 'Diagnosis'], rows: [['2031-05-01', 'K', 'Fever']] });
    expect(parseCsvText('Date,Grade\n2031-05-01,K\n').underTitle).toBeUndefined();
  });
});

describe('parseXlsx', () => {
  it('reads every sheet, with dates as dates and formulas as their values', async () => {
    const sheets = await parseXlsx(new Blob([readFileSync(fixture('made-up-workbook.xlsx'))]));
    expect(sheets.map((s) => s.name)).toEqual(['Notes', 'Tickets']);

    const tickets = sheets[1];
    expect(tickets.columns).toEqual([
      'Ticket ID',
      'Subject',
      'Created At',
      'Resolved At',
      'First Response (min)',
      'Hours',
    ]);
    expect(tickets.rows).toHaveLength(4);
    expect(tickets.rows[0][2]).toEqual(new Date(Date.UTC(2027, 2, 14, 9, 12)));
    expect(tickets.rows[2][3]).toBeNull();
    expect(tickets.rows[1][4]).toBe(47);
  });

  it('suggests the sheet with the most data', async () => {
    const sheets = await parseXlsx(new Blob([readFileSync(fixture('made-up-workbook.xlsx'))]));
    expect(sheets[largestSheet(sheets)].name).toBe('Tickets');
  });
});
