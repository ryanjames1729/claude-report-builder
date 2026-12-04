import { coerceCell, type Value } from './coerce';
import type { Cell, ParsedTable } from './parse';
import type { TemplateField } from '../templates/schema';

/** For each template field, the index of the file column that feeds it, or null. */
export type Mapping = Record<string, number | null>;

function normalise(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Matches file columns to template fields by name. Only exact matches (ignoring case,
 * spaces and punctuation) against the field's aliases, label or key count: a wrong
 * guess is worse than asking. A column feeds at most one field.
 */
export function autoMatch(fields: TemplateField[], columns: string[]): Mapping {
  const byName = new Map<string, number>();
  columns.forEach((column, index) => {
    const name = normalise(column);
    if (!byName.has(name)) byName.set(name, index);
  });

  const mapping: Mapping = {};
  const taken = new Set<number>();
  for (const field of fields) {
    mapping[field.key] = null;
    // A field the user must ask for is never filled in for them, whatever the column is called.
    if (field.matchByHand) continue;
    for (const candidate of [...field.aliases, field.label, field.key]) {
      const index = byName.get(normalise(candidate));
      if (index !== undefined && !taken.has(index)) {
        mapping[field.key] = index;
        taken.add(index);
        break;
      }
    }
  }
  return mapping;
}

export function missingRequired(fields: TemplateField[], mapping: Mapping): TemplateField[] {
  return fields.filter((field) => field.required && (mapping[field.key] ?? null) === null);
}

/**
 * Required fields matched to a column where nothing could be read as the field's type,
 * such as a number field pointed at a column of text. That is a wrong match, not messy data.
 */
export function unusableRequired(fields: TemplateField[], mapped: MappedRows): TemplateField[] {
  return fields.filter((field) => {
    const issue = mapped.issues[field.key];
    return field.required && issue !== undefined && issue.filled > 0 && issue.unreadable === issue.filled;
  });
}

export interface FieldIssue {
  /** Cells that had something in them. */
  filled: number;
  /** Of those, cells that could not be read as the field's type and were left blank. */
  unreadable: number;
  /** One unreadable cell, to show the user. */
  example?: string;
}

export interface MappedRows {
  /** Keys of the fields that were mapped, in template order. Columns of `rows` follow this order. */
  fieldKeys: string[];
  rows: Value[][];
  issues: Record<string, FieldIssue>;
}

/**
 * Builds the rows to store: only mapped fields, each converted to its type.
 * Every other column of the file is left behind.
 */
export function applyMapping(fields: TemplateField[], mapping: Mapping, table: ParsedTable): MappedRows {
  const used = fields.filter((field) => (mapping[field.key] ?? null) !== null);
  const issues: Record<string, FieldIssue> = {};
  for (const field of used) issues[field.key] = { filled: 0, unreadable: 0 };

  // For a share: which cells were written with a percent sign, to be divided by 100 whatever the rest say.
  const asPercent = new Map<string, Set<number>>();
  const rows = table.rows.map((row, at) =>
    used.map((field) => {
      const cell: Cell = row[mapping[field.key]!] ?? null;
      const { value, ok } = coerceCell(field.type, cell);
      const issue = issues[field.key];
      if (cell !== null) issue.filled += 1;
      if (!ok) {
        issue.unreadable += 1;
        issue.example ??= String(cell).slice(0, 40);
      }
      if (field.share && typeof cell === 'string' && cell.trim().endsWith('%')) {
        if (!asPercent.has(field.key)) asPercent.set(field.key, new Set());
        asPercent.get(field.key)!.add(at);
      }
      return value;
    }),
  );

  used.forEach((field, column) => {
    if (!field.share) return;
    const percent = asPercent.get(field.key) ?? new Set<number>();
    // A column of plain numbers that goes above 1 is in whole percents: 50 means a half, and 1 means 1%.
    const wholePercents = rows.some((row, at) => !percent.has(at) && typeof row[column] === 'number' && (row[column] as number) > 1);
    rows.forEach((row, at) => {
      const value = row[column];
      if (typeof value !== 'number') return;
      const share = percent.has(at) || wholePercents ? value / 100 : value;
      if (share >= 0 && share <= 1) {
        row[column] = share;
        return;
      }
      row[column] = null;
      const issue = issues[field.key];
      issue.unreadable += 1;
      issue.example ??= String(table.rows[at][mapping[field.key]!]).slice(0, 40);
    });
  });

  return { fieldKeys: used.map((field) => field.key), rows, issues };
}

/** The first non-empty value in a column, for the "Example" shown beside each match. */
export function exampleOf(table: ParsedTable, column: number): Cell {
  for (const row of table.rows) {
    const cell = row[column];
    if (cell !== null && cell !== undefined) return cell;
  }
  return null;
}
