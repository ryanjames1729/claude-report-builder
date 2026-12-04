import { sameValue, type Value } from './coerce';

export interface RowSet {
  /** Field keys; the columns of every row follow this order. */
  fieldKeys: string[];
  rows: Value[][];
}

export interface MergeSummary {
  /** "new": first file of a dataset. "merged": matched on the key field. "replaced": no key field, so the file took the place of the old rows. */
  mode: 'new' | 'merged' | 'replaced';
  /** Rows in the file. */
  incoming: number;
  added: number;
  updated: number;
  unchanged: number;
  /** Rows left out because their key was empty. */
  skipped: number;
  /** Rows that repeated a key seen earlier in the same file; the last one wins. */
  repeated: number;
  before: number;
  after: number;
}

function keyOf(value: Value): string | null {
  if (value === null || Array.isArray(value)) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

/**
 * A dataset's key is stored as one string. When several fields together tell rows apart
 * (a student and a day), their keys are joined with a plus sign, which no field key contains.
 */
export function joinKeyFields(fields: string[]): string | null {
  return fields.length === 0 ? null : fields.join('+');
}

export function keyFieldsOf(keyField: string | null): string[] {
  return keyField === null || keyField === '' ? [] : keyField.split('+');
}

/** True when every field of the key is among these fields. With no key, false. */
export function hasKeyFields(fieldKeys: string[], keyField: string | null): boolean {
  const parts = keyFieldsOf(keyField);
  return parts.length > 0 && parts.every((part) => fieldKeys.includes(part));
}

/** The key of one row: every part of it, or null if any part is empty. */
function rowKey(row: Value[], at: number[]): string | null {
  const parts: string[] = [];
  for (const index of at) {
    const part = keyOf(row[index]);
    if (part === null) return null;
    parts.push(part);
  }
  return parts.join('\u0001');
}

/**
 * Adds a file's rows to a dataset.
 *
 * With a key, rows are matched on it: new keys are added, known keys are updated in place.
 * The key is one field, or several joined with a plus sign that tell a row apart together.
 * An update only touches the fields the file brought; fields the file did not map keep
 * their saved values. Without a key, or when the file or the saved rows lack part of it,
 * there is nothing to match on, so the file replaces the saved rows rather than risk
 * doubling them.
 */
export function mergeRows(
  existing: RowSet | null,
  incoming: RowSet,
  keyField: string | null,
): RowSet & { summary: MergeSummary } {
  const before = existing?.rows.length ?? 0;
  const keyParts = keyFieldsOf(keyField);
  const incomingKeyAt = keyParts.map((part) => incoming.fieldKeys.indexOf(part));

  if (!hasKeyFields(incoming.fieldKeys, keyField) || (existing && !hasKeyFields(existing.fieldKeys, keyField))) {
    return {
      fieldKeys: incoming.fieldKeys,
      rows: incoming.rows,
      summary: {
        mode: existing ? 'replaced' : 'new',
        incoming: incoming.rows.length,
        added: incoming.rows.length,
        updated: 0,
        unchanged: 0,
        skipped: 0,
        repeated: 0,
        before,
        after: incoming.rows.length,
      },
    };
  }

  // Result columns: the dataset's own, then any the file adds.
  const fieldKeys = existing ? [...existing.fieldKeys] : [];
  for (const key of incoming.fieldKeys) if (!fieldKeys.includes(key)) fieldKeys.push(key);
  const width = fieldKeys.length;
  const target = incoming.fieldKeys.map((key) => fieldKeys.indexOf(key));
  const keyAt = keyParts.map((part) => fieldKeys.indexOf(part));

  const rows: Value[][] = (existing?.rows ?? []).map((row) => {
    const copy = row.slice();
    while (copy.length < width) copy.push(null);
    return copy;
  });
  const indexByKey = new Map<string, number>();
  rows.forEach((row, index) => {
    const key = rowKey(row, keyAt);
    if (key !== null) indexByKey.set(key, index);
  });

  // Within the file, the last row for a key wins.
  const latest = new Map<string, Value[]>();
  let skipped = 0;
  let repeated = 0;
  for (const row of incoming.rows) {
    const key = rowKey(row, incomingKeyAt);
    if (key === null) {
      skipped += 1;
      continue;
    }
    if (latest.has(key)) repeated += 1;
    latest.set(key, row);
  }

  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const [key, row] of latest) {
    const at = indexByKey.get(key);
    if (at === undefined) {
      const fresh: Value[] = new Array(width).fill(null);
      row.forEach((value, i) => (fresh[target[i]] = value));
      indexByKey.set(key, rows.length);
      rows.push(fresh);
      added += 1;
      continue;
    }
    const saved = rows[at];
    let changed = false;
    row.forEach((value, i) => {
      if (!sameValue(saved[target[i]], value)) {
        saved[target[i]] = value;
        changed = true;
      }
    });
    if (changed) updated += 1;
    else unchanged += 1;
  }

  return {
    fieldKeys,
    rows,
    summary: {
      mode: existing ? 'merged' : 'new',
      incoming: incoming.rows.length,
      added,
      updated,
      unchanged,
      skipped,
      repeated,
      before,
      after: rows.length,
    },
  };
}
