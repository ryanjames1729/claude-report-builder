import { z } from 'zod';
import { MAX_QUESTIONS, MAX_QUESTION_LENGTH, type ReportState, type ReportStore } from './reportState';
import type { DatasetStore, StoredDataset } from './store';

const FORMAT = 'report-builder-backup';

const value = z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]);

const count = z.number().int().nonnegative();

const retention = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('keep') }),
  z.object({ kind: z.literal('session') }),
  z.object({ kind: z.literal('days'), days: z.number().int().positive() }),
]);

const dataset = z.object({
  meta: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    templateId: z.string().min(1),
    fieldKeys: z.array(z.string()),
    keyField: z.string().nullable(),
    rowCount: z.number().int().nonnegative(),
    bytes: z.number().nonnegative(),
    createdAt: z.number(),
    lastUsedAt: z.number(),
    retention,
    merges: z.array(
      z.object({
        at: z.number(),
        fileName: z.string(),
        mode: z.enum(['new', 'merged', 'replaced']),
        incoming: count,
        added: count,
        updated: count,
        unchanged: count,
        skipped: count,
        repeated: count,
        before: count,
        after: count,
      }),
    ),
  }),
  rows: z.array(z.array(value)),
});

/** Report edits: wording, settings and colour choices. Checked for shape only; they hold no rows. */
const report = z.looseObject({
  id: z.string().min(1),
  templateId: z.string().min(1),
  datasetName: z.string(),
  settings: z.record(z.string(), z.unknown()),
  views: z.record(z.string(), z.unknown()),
  // Questions are read by the report as soon as it opens, so a damaged one is refused here.
  questions: z
    .array(z.looseObject({ id: z.string().min(1), text: z.string().min(1).max(MAX_QUESTION_LENGTH), metric: z.string().nullable().optional() }))
    .max(MAX_QUESTIONS)
    .optional(),
  updatedAt: z.number(),
});

const backup = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  exportedAt: z.number(),
  datasets: z.array(dataset),
  reports: z.array(report).default([]),
});

export type Backup = z.infer<typeof backup>;

/** Everything the app holds, as one object. The backup is as sensitive as the data in it. */
export async function makeBackup(store: DatasetStore, now: number, reports?: ReportStore): Promise<Backup> {
  const datasets: StoredDataset[] = [];
  for (const meta of await store.list()) {
    const stored = await store.get(meta.id);
    if (stored) datasets.push(stored);
  }
  const edits = reports ? ((await reports.list()) as unknown as Backup['reports']) : [];
  return { format: FORMAT, version: 1, exportedAt: now, datasets, reports: edits };
}

export class BackupError extends Error {}

export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not a Report Builder backup.');
  }
  const parsed = backup.safeParse(raw);
  if (!parsed.success) {
    const isOurs = typeof raw === 'object' && raw !== null && (raw as { format?: unknown }).format === FORMAT;
    throw new BackupError(
      isOurs
        ? 'This backup is damaged or was made by a newer version of the app.'
        : 'This file is not a Report Builder backup.',
    );
  }
  for (const { meta, rows } of parsed.data.datasets) {
    if (rows.some((row) => row.length !== meta.fieldKeys.length)) {
      throw new BackupError(`This backup is damaged: "${meta.name}" has rows that do not match its columns.`);
    }
  }
  return parsed.data;
}

/**
 * Puts a backup's datasets back. A dataset already present (same id) is replaced.
 * Restoring counts as using the data: a dataset with a time limit starts its limit again from
 * `now`, so an old backup is not deleted the next time the app opens.
 */
export async function restoreBackup(store: DatasetStore, data: Backup, reports?: ReportStore, now: number = Date.now()): Promise<number> {
  for (const { meta, rows } of data.datasets) {
    await store.put({ meta: { ...meta, rowCount: rows.length, lastUsedAt: now }, rows });
  }
  if (reports) {
    for (const state of data.reports) await reports.put(state as unknown as ReportState);
  }
  return data.datasets.length;
}

export function backupFileName(now: number): string {
  return `report-builder-backup-${new Date(now).toISOString().slice(0, 10)}.json`;
}
