import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { largestSheet, parseCsvText, parseXlsx } from '../../src/data/parse';

/**
 * Checks against real exports. These never live in the repo: point
 * REPORT_BUILDER_REAL_DATA at a folder that holds them. Skipped otherwise.
 */
const dir = process.env.REPORT_BUILDER_REAL_DATA;
const files = dir && existsSync(dir) ? readdirSync(dir) : [];
const csv = files.find((f) => f.endsWith('.csv'));
const xlsx = files.find((f) => f.endsWith('.xlsx') && /ticket/i.test(f));

describe.skipIf(!csv)('real help desk export (CSV)', () => {
  it('has one row per ticket', () => {
    const table = parseCsvText(readFileSync(join(dir!, csv!), 'utf8'));
    expect(table.rows).toHaveLength(2947);
    expect(table.columns).toHaveLength(35);
    expect(table.columns[0]).toBe('Ticket ID');
    expect(new Set(table.rows.map((r) => r[0])).size).toBe(2947);
  });
});

describe.skipIf(!xlsx)('real Ticket Insights workbook', () => {
  it('suggests the Tickets tab, with every ticket and real dates', async () => {
    const sheets = await parseXlsx(new Blob([readFileSync(join(dir!, xlsx!))]));
    const tickets = sheets[largestSheet(sheets)];
    expect(tickets.name).toBe('Tickets');
    expect(tickets.rows).toHaveLength(3262);
    const created = tickets.rows[0][tickets.columns.indexOf('Created At')];
    expect(created).toBeInstanceOf(Date);
    expect((created as Date).getUTCMilliseconds()).toBe(0);
  });
});
