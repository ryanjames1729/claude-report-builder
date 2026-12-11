import { isBlank, type Row } from './filter';

const DAY = 86_400_000;

export interface ClusterRule {
  /** The fields a cluster's rows share, such as the illness and the grade. */
  by: string[];
  /** The date that places a row. */
  dateField: string;
  /** The fewest rows that make a cluster. */
  size: number;
  /** The most days, counted in a row, that `size` rows may span: 7 is a Monday to the Sunday after. */
  days: number;
}

export interface Cluster {
  /** What its rows share, one for each `by` field, as first written. */
  groups: string[];
  /** Its rows, earliest first. */
  rows: Row[];
  /** Midnight at the start of the first and of the last day a row is dated. */
  first: number;
  last: number;
}

const shared = (row: Row, by: string[]): string[] | null => {
  const values: string[] = [];
  for (const field of by) {
    const value = row[field];
    if (isBlank(value)) return null;
    values.push(String(value).trim());
  }
  return values;
};

/**
 * Finds clusters: rows that share every `by` field, at least `size` of them, dated within
 * `days` days in a row.
 *
 * The test is made on rows in date order. Any `size` rows next to each other in that order
 * whose first and last days are no more than `days` days apart, both days counted, are a run.
 * Three rows on a Monday, a Thursday and the Sunday after are within 7 days; a Monday and the
 * Monday after are 8. Runs that share a row are one cluster, so an illness that keeps arriving
 * is listed once, with its first and last day, however long it lasts. Two runs with a gap
 * between them that no run bridges are two clusters.
 *
 * Only the day counts, not the time of day. A row with nothing in a `by` field, or with no
 * date, belongs to no cluster. Clusters come back earliest first.
 */
export function findClusters(rows: Row[], rule: ClusterRule): Cluster[] {
  if (!Number.isFinite(rule.size) || !Number.isFinite(rule.days)) return [];
  const size = Math.max(2, Math.floor(rule.size));
  const days = Math.max(1, Math.floor(rule.days));

  const groups = new Map<string, { names: string[]; dated: { row: Row; day: number }[] }>();
  for (const row of rows) {
    const at = row[rule.dateField];
    if (typeof at !== 'number') continue;
    const names = shared(row, rule.by);
    if (!names) continue;
    const id = names.map((name) => name.toLowerCase()).join('\u0000');
    const group = groups.get(id) ?? { names, dated: [] };
    groups.set(id, group);
    group.dated.push({ row, day: Math.floor(at / DAY) });
  }

  const found: Cluster[] = [];
  for (const { names, dated } of groups.values()) {
    if (dated.length < size) continue;
    dated.sort((a, b) => a.day - b.day);
    // A run is rows `from` to `from + size - 1`. Runs are met in order, so a run shares a row
    // with the cluster being built exactly when it starts at or before that cluster's last row.
    const spans: { from: number; to: number }[] = [];
    for (let from = 0; from + size <= dated.length; from++) {
      const to = from + size - 1;
      if (dated[to].day - dated[from].day + 1 > days) continue;
      const open = spans[spans.length - 1];
      if (open && from <= open.to) open.to = to;
      else spans.push({ from, to });
    }
    for (const span of spans) {
      const members = dated.slice(span.from, span.to + 1);
      found.push({ groups: names, rows: members.map((m) => m.row), first: members[0].day * DAY, last: members[members.length - 1].day * DAY });
    }
  }
  return found.sort((a, b) => a.first - b.first || a.last - b.last || a.groups.join(' ').localeCompare(b.groups.join(' ')));
}
