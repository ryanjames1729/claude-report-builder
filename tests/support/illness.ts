import { readFileSync } from 'node:fs';
import { readFor, type FileAsRead } from '../../src/data/combine';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { largestSheet, parseXlsx } from '../../src/data/parse';
import { createEngine, type Engine } from '../../src/engine/evaluate';
import type { ViewKey } from '../../src/templates/schema';
import { loadTemplate } from './questions';

export const ILLNESS_SAMPLE = new URL('../../samples/illness-tracking-sample.xlsx', import.meta.url);

/** The made-up tracking workbook as the app reads it for Illness Tracking: every month's tab as one set of rows. */
export async function illnessWorkbook(): Promise<FileAsRead> {
  const sheets = await parseXlsx(new Blob([readFileSync(ILLNESS_SAMPLE)]));
  const file = { fileName: 'illness-tracking-sample.xlsx', kind: 'xlsx' as const, sheets, suggestedSheet: largestSheet(sheets), elapsedMs: 0 };
  return readFor(loadTemplate('illness-tracking'), file);
}

/** An engine on the made-up workbook, with its columns matched the way the app matches them. */
export async function illnessEngine(viewKey: ViewKey = 'monthly', settings?: Record<string, unknown>): Promise<Engine> {
  const template = loadTemplate('illness-tracking');
  const read = await illnessWorkbook();
  const table = read.sheets[read.suggestedSheet];
  const data = applyMapping(template.fields, autoMatch(template.fields, table.columns), table);
  return createEngine({ template, viewKey, data, settings });
}
