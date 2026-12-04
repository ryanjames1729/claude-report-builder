import type { MappedRows } from './mapping';
import { hasKeyFields, joinKeyFields, mergeRows, type MergeSummary } from './merge';
import { sizeOf, type DatasetMeta, type DatasetStore, type Retention } from './store';
import type { Template } from '../templates/schema';

const MERGE_HISTORY = 10;

export interface SaveRequest {
  template: Template;
  fileName: string;
  mapped: MappedRows;
  /** The dataset to add to, or the name and retention for a new one. */
  target: { datasetId: string } | { name: string; retention: Retention };
  now: number;
}

export interface SaveResult {
  meta: DatasetMeta;
  summary: MergeSummary;
}

/** The fields that tell this report type's rows apart, as a dataset stores them. Null when it has none. */
export function templateKeyField(template: Template): string | null {
  return joinKeyFields(template.fields.filter((field) => field.mergeKey).map((field) => field.key));
}

/**
 * True when adding a file to saved data would replace its rows, because the two cannot be
 * matched row by row. Data saved before its report type had a key takes the key the type has now.
 */
export function wouldReplace(template: Template, saved: Pick<DatasetMeta, 'keyField' | 'fieldKeys'>, incomingFieldKeys: string[]): boolean {
  const keyField = saved.keyField ?? templateKeyField(template);
  return !hasKeyFields(incomingFieldKeys, keyField) || !hasKeyFields(saved.fieldKeys, keyField);
}

/** Saves a mapped file: into a new dataset, or merged into an existing one. */
export async function saveMappedFile(store: DatasetStore, request: SaveRequest): Promise<SaveResult> {
  const { template, mapped, target, now, fileName } = request;
  const templateKey = templateKeyField(template);
  const existing = 'datasetId' in target ? await store.get(target.datasetId) : undefined;
  if ('datasetId' in target && !existing) throw new Error('That saved dataset no longer exists.');

  // Data saved before its report type had a key takes the key the type has now, if its rows hold it.
  const keyField = existing ? (existing.meta.keyField ?? templateKey) : templateKey;
  const merged = mergeRows(
    existing ? { fieldKeys: existing.meta.fieldKeys, rows: existing.rows } : null,
    { fieldKeys: mapped.fieldKeys, rows: mapped.rows },
    keyField,
  );

  const base = existing?.meta;
  const meta: DatasetMeta = {
    id: base?.id ?? crypto.randomUUID(),
    name: base?.name ?? ('name' in target ? target.name : template.name),
    templateId: template.id,
    fieldKeys: merged.fieldKeys,
    keyField: merged.summary.mode === 'merged' ? keyField : hasKeyFields(mapped.fieldKeys, templateKey) ? templateKey : null,
    rowCount: merged.rows.length,
    bytes: sizeOf(merged.rows),
    createdAt: base?.createdAt ?? now,
    lastUsedAt: now,
    retention: base?.retention ?? ('retention' in target ? target.retention : { kind: 'keep' }),
    merges: [{ ...merged.summary, at: now, fileName }, ...(base?.merges ?? [])].slice(0, MERGE_HISTORY),
  };

  await store.put({ meta, rows: merged.rows });
  return { meta, summary: merged.summary };
}

/** Marks a dataset as used now, which restarts any "delete after N days" clock. */
export async function touchDataset(store: DatasetStore, meta: DatasetMeta, now: number): Promise<DatasetMeta> {
  const next = { ...meta, lastUsedAt: now };
  await store.putMeta(next);
  return next;
}
