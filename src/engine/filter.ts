import type { Value } from '../data/coerce';
import type { Filter } from '../templates/schema';

/** One row, by field key. Fields the file did not bring are simply absent. */
export type Row = Record<string, Value | undefined>;
export type Settings = Record<string, unknown>;

type Operand = string | number | boolean | null | undefined | string[];

export function isBlank(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  );
}

function resolve(value: unknown, row: Row, settings: Settings): unknown {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    if ('setting' in value) return settings[(value as { setting: string }).setting];
    // Another field of the same row. A field the file did not bring compares as empty.
    if ('field' in value) return row[(value as { field: string }).field] ?? null;
  }
  return value;
}

function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.trim().toLowerCase() === b.trim().toLowerCase();
  return a === b;
}

/** Text compares without regard to case. A list field equals a value when it contains it. */
function equals(field: Operand, wanted: unknown): boolean {
  if (Array.isArray(field)) return field.some((item) => same(item, wanted));
  return same(field, wanted);
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function compare(field: Operand, wanted: unknown, test: (a: number, b: number) => boolean): boolean {
  return typeof field === 'number' && typeof wanted === 'number' && test(field, wanted);
}

/** Does this row pass the filter? An empty value never passes a size comparison. */
export function matches(filter: Filter, row: Row, settings: Settings): boolean {
  if ('all' in filter) return filter.all.every((f) => matches(f, row, settings));
  if ('any' in filter) return filter.any.some((f) => matches(f, row, settings));
  if ('not' in filter) return !matches(filter.not, row, settings);

  const field = row[filter.field];
  const wanted = Array.isArray(filter.value)
    ? filter.value.map((v) => resolve(v, row, settings))
    : resolve(filter.value, row, settings);

  switch (filter.op) {
    case 'isEmpty':
      return isBlank(field);
    case 'notEmpty':
      return !isBlank(field);
    case 'eq':
      return equals(field, wanted);
    case 'ne':
      return !equals(field, wanted);
    case 'in':
      return asList(wanted).some((w) => equals(field, w));
    case 'notIn':
      return !asList(wanted).some((w) => equals(field, w));
    case 'lt':
      return compare(field, wanted, (a, b) => a < b);
    case 'lte':
      return compare(field, wanted, (a, b) => a <= b);
    case 'gt':
      return compare(field, wanted, (a, b) => a > b);
    case 'gte':
      return compare(field, wanted, (a, b) => a >= b);
    case 'between': {
      const [low, high] = asList(wanted);
      return compare(field, low, (a, b) => a >= b) && compare(field, high, (a, b) => a <= b);
    }
  }
}

export function allOf(...filters: (Filter | undefined)[]): Filter | undefined {
  const present = filters.filter((f): f is Filter => f !== undefined);
  if (present.length === 0) return undefined;
  return present.length === 1 ? present[0] : { all: present };
}
