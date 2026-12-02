import type { DatasetMeta, DatasetStore, Retention } from './store';

const DAY_MS = 86_400_000;

/** Choices offered for "delete after this long without use". */
export const RETENTION_DAYS = [30, 90, 180, 365] as const;

export function isExpired(meta: DatasetMeta, now: number): boolean {
  return meta.retention.kind === 'days' && now - meta.lastUsedAt > meta.retention.days * DAY_MS;
}

/** When a dataset with a time limit will be removed if it is not used again, or null. */
export function expiresAt(meta: DatasetMeta): number | null {
  return meta.retention.kind === 'days' ? meta.lastUsedAt + meta.retention.days * DAY_MS : null;
}

/**
 * Removes datasets that have gone unused past their limit. This runs when the app opens,
 * so it is a tidy-up: data stays on disk until the app is next opened after the limit.
 */
export async function purgeExpired(store: DatasetStore, now: number): Promise<DatasetMeta[]> {
  const expired = (await store.list()).filter((meta) => isExpired(meta, now));
  for (const meta of expired) await store.remove(meta.id);
  return expired;
}

export function describeRetention(retention: Retention): string {
  switch (retention.kind) {
    case 'keep':
      return 'Kept on this computer';
    case 'session':
      return 'This session only';
    case 'days':
      return `Deleted after ${retention.days} days without use`;
  }
}

export function sameRetention(a: Retention, b: Retention): boolean {
  return a.kind === b.kind && (a.kind !== 'days' || (b.kind === 'days' && a.days === b.days));
}
