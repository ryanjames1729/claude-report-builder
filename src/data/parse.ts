import Papa from 'papaparse';
import readXlsxFile from 'read-excel-file/universal';

/** One cell as read from a file. CSV cells are always text or empty; workbook cells keep their type. */
export type Cell = string | number | boolean | Date | null;

export interface ParsedTable {
  /** Column names, made unique and never empty. */
  columns: string[];
  /** Data rows, each the same length as `columns`. */
  rows: Cell[][];
}

/** A table, and the same rows read another way where the sheet allows it. */
export interface ReadTable extends ParsedTable {
  /**
   * The sheet read with its first line taken as a title and the line under it as the headings.
   * Only there when the sheet looks like that. A report type that expects a title line uses it.
   */
  underTitle?: ParsedTable;
}

export interface ParsedSheet extends ReadTable {
  name: string;
}

export type FileKind = 'csv' | 'xlsx' | 'unsupported';

export function detectKind(fileName: string): FileKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  return 'unsupported';
}

function isEmpty(cell: unknown): boolean {
  return cell === null || cell === undefined || (typeof cell === 'string' && cell.trim() === '');
}

/** Names columns from the header row: trimmed, blanks filled in, repeats numbered. */
export function nameColumns(header: unknown[]): string[] {
  const seen = new Map<string, number>();
  return header.map((raw, index) => {
    let name = isEmpty(raw) ? `Column ${index + 1}` : String(raw).replace(/^﻿/, '').trim();
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    if (count > 1) name = `${name} (${count})`;
    return name;
  });
}

/**
 * Turns raw rows (first row is the header) into a table: drops trailing empty
 * columns and fully empty rows, and pads or trims every row to the header width.
 */
export function toTable(raw: unknown[][], clean: (cell: unknown) => Cell): ParsedTable {
  const firstRow = raw.findIndex((row) => row.some((cell) => !isEmpty(cell)));
  if (firstRow === -1) return { columns: [], rows: [] };

  const body = raw.slice(firstRow + 1).filter((row) => row.some((cell) => !isEmpty(cell)));
  let width = 0;
  for (const row of [raw[firstRow], ...body]) {
    for (let i = row.length - 1; i >= width; i--) {
      if (!isEmpty(row[i])) {
        width = i + 1;
        break;
      }
    }
  }

  const header = Array.from({ length: width }, (_, i) => raw[firstRow][i]);
  const rows = body.map((row) => Array.from({ length: width }, (_, i) => clean(row[i])));
  return { columns: nameColumns(header), rows };
}

const filledCells = (row: unknown[]) => row.reduce<number>((n, cell) => n + (isEmpty(cell) ? 0 : 1), 0);

/**
 * Reads a sheet whose headings sit under a title line: "Tracking 2026-27" alone in the first
 * filled row, and the column names in the next. It is a title only when that first row has
 * one filled cell and the next filled row has several, so a one-column sheet is not misread.
 * Gives nothing for a sheet that does not look like that.
 */
export function tableUnderTitle(raw: unknown[][], clean: (cell: unknown) => Cell): ParsedTable | undefined {
  const first = raw.findIndex((row) => filledCells(row) > 0);
  if (first === -1 || filledCells(raw[first]) !== 1) return undefined;
  const second = raw.findIndex((row, index) => index > first && filledCells(row) > 0);
  if (second === -1 || filledCells(raw[second]) < 2) return undefined;
  return toTable(raw.slice(second), clean);
}

/** A sheet both ways: first filled row as headings, and under a title line where there is one. */
function readTable(raw: unknown[][], clean: (cell: unknown) => Cell): ReadTable {
  const underTitle = tableUnderTitle(raw, clean);
  return underTitle ? { ...toTable(raw, clean), underTitle } : toTable(raw, clean);
}

function cleanCsvCell(cell: unknown): Cell {
  if (isEmpty(cell)) return null;
  return String(cell);
}

/** Workbook dates arrive with floating-point drift (09:24:59.999 for 09:25), so round to the second. */
function cleanXlsxCell(cell: unknown): Cell {
  if (isEmpty(cell)) return null;
  if (cell instanceof Date) return new Date(Math.round(cell.getTime() / 1000) * 1000);
  if (typeof cell === 'string' || typeof cell === 'number' || typeof cell === 'boolean') return cell;
  return String(cell);
}

export function parseCsvText(text: string): ReadTable {
  const result = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' });
  const fatal = result.errors.find((e) => e.type === 'Delimiter' && result.data.length === 0);
  if (fatal) throw new Error('This file could not be read as a table.');
  return readTable(result.data, cleanCsvCell);
}

/** Reads every sheet of a workbook. Formula cells give their last calculated value. */
export async function parseXlsx(input: Blob | ArrayBuffer): Promise<ParsedSheet[]> {
  const sheets = await readXlsxFile(input);
  return sheets.map(({ sheet, data }) => ({ name: sheet, ...readTable(data as unknown[][], cleanXlsxCell) }));
}

/** The sheet most likely to hold the data: the one with the most cells. */
export function largestSheet(sheets: ParsedSheet[]): number {
  let best = 0;
  let bestSize = -1;
  sheets.forEach((sheet, index) => {
    const size = sheet.rows.length * sheet.columns.length;
    if (size > bestSize) {
      best = index;
      bestSize = size;
    }
  });
  return best;
}

export interface LoadedFile {
  fileName: string;
  kind: 'csv' | 'xlsx';
  /** A CSV has one sheet; a workbook has one per tab. */
  sheets: ParsedSheet[];
  /** Index of the sheet to show first. */
  suggestedSheet: number;
  /** How long reading took, in milliseconds. */
  elapsedMs: number;
}

export class UnsupportedFileError extends Error {
  constructor(fileName: string) {
    super(`"${fileName}" is not a CSV or Excel (.xlsx) file.`);
    this.name = 'UnsupportedFileError';
  }
}

/** Reads a file the user picked. Nothing here touches the network. */
export async function loadFile(file: File): Promise<LoadedFile> {
  const kind = detectKind(file.name);
  if (kind === 'unsupported') throw new UnsupportedFileError(file.name);
  const started = performance.now();
  let sheets: ParsedSheet[];
  if (kind === 'csv') {
    sheets = [{ name: file.name, ...parseCsvText(await file.text()) }];
  } else {
    sheets = await parseXlsx(file);
  }
  return {
    fileName: file.name,
    kind,
    sheets,
    suggestedSheet: largestSheet(sheets),
    elapsedMs: performance.now() - started,
  };
}
