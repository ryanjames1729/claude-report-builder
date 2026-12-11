import type { Template, TemplateField } from '../templates/schema';
import { autoMatch, missingRequired } from './mapping';
import { largestSheet, type Cell, type LoadedFile, type ParsedSheet } from './parse';

/** Why a tab was left out of the joined rows. */
export type LeftOut =
  /** It has the columns, or no columns at all, and nothing under them. */
  | { name: string; why: 'noRows' }
  /** It has rows, but no column for these required fields: it is a tab of something else. */
  | { name: string; why: 'noColumns'; missing: string[] };

/** Which tabs of a workbook were read as one set of rows, and which were not. */
export interface TabsRead {
  used: { name: string; rows: number }[];
  leftOut: LeftOut[];
}

/** A file as one report type reads it. */
export interface FileAsRead extends LoadedFile {
  /** Present when the only sheet in `sheets` is every fitting tab joined together. */
  joined?: TabsRead;
}

/** The name of the joined sheet in the list of sheets. */
export const ALL_TABS = 'All tabs together';

/**
 * Joins the tabs of a workbook into one table. Each tab's columns are matched to the fields by
 * name on their own, because a workbook kept by hand names the same column differently from
 * tab to tab. The joined table has one column for each field found on any tab, named by the
 * field's label, so nothing else in a tab is carried over. A field a tab lacks is empty there.
 * A field the user must match by hand is never matched here, so it is never carried.
 */
export function joinTabs(fields: TemplateField[], sheets: ParsedSheet[]): { sheet: ParsedSheet; tabs: TabsRead } | undefined {
  const tabs: TabsRead = { used: [], leftOut: [] };
  const fitting: { sheet: ParsedSheet; mapping: Record<string, number | null> }[] = [];
  for (const sheet of sheets) {
    if (sheet.rows.length === 0) {
      tabs.leftOut.push({ name: sheet.name, why: 'noRows' });
      continue;
    }
    const mapping = autoMatch(fields, sheet.columns);
    const missing = missingRequired(fields, mapping);
    if (missing.length > 0) {
      tabs.leftOut.push({ name: sheet.name, why: 'noColumns', missing: missing.map((field) => field.label) });
      continue;
    }
    fitting.push({ sheet, mapping });
    tabs.used.push({ name: sheet.name, rows: sheet.rows.length });
  }
  if (fitting.length === 0) return undefined;

  const carried = fields.filter((field) => fitting.some(({ mapping }) => (mapping[field.key] ?? null) !== null));
  const rows: Cell[][] = [];
  for (const { sheet, mapping } of fitting) {
    for (const row of sheet.rows) rows.push(carried.map((field) => (mapping[field.key] === null ? null : (row[mapping[field.key]!] ?? null))));
  }
  return { sheet: { name: ALL_TABS, columns: carried.map((field) => field.label), rows }, tabs };
}

/**
 * A file as this report type reads it. For most that is the file as it is. A report type that
 * expects a title line gets each sheet read under its title where it has one. One that reads
 * every tab gets the joined rows and nothing else: one sheet whose only columns are the report's
 * own fields, whether the file has ten tabs or one, so a column the report has no field for (a
 * name, a note) is not offered for matching and is not in the preview. Only where no tab has the
 * required columns under names the report knows are the tabs themselves offered, so the user can
 * match them by hand.
 */
export function readFor(template: Template, file: LoadedFile): FileAsRead {
  if (!template.titleLine && !template.everyTab) return file;
  const sheets: ParsedSheet[] = file.sheets.map((sheet) =>
    template.titleLine && sheet.underTitle ? { name: sheet.name, ...sheet.underTitle } : sheet,
  );
  const joined = template.everyTab ? joinTabs(template.fields, sheets) : undefined;
  if (!joined) return { ...file, sheets, suggestedSheet: largestSheet(sheets) };
  return { ...file, sheets: [joined.sheet], suggestedSheet: 0, joined: joined.tabs };
}
