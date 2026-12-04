import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { BackupError, makeBackup, parseBackup, restoreBackup } from '../src/data/backup';
import { saveMappedFile, touchDataset } from '../src/data/datasets';
import { expiresAt, isExpired, purgeExpired } from '../src/data/retention';
import { browserStore, memoryStore, routedStore, type DatasetMeta, type DatasetStore, type Retention } from '../src/data/store';
import { validateTemplate, type Template } from '../src/templates/schema';

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 3, 1);

function meta(id: string, retention: Retention, lastUsedAt: number): DatasetMeta {
  return { id, name: id, templateId: 't', fieldKeys: ['id'], keyField: 'id', rowCount: 1, bytes: 10, createdAt: lastUsedAt, lastUsedAt, retention, merges: [] };
}

const template = (() => {
  const result = validateTemplate({
    id: 'tickets',
    name: 'Tickets',
    description: 'Test template',
    version: 1,
    fields: [
      { key: 'id', label: 'ID', type: 'text', required: true, mergeKey: true },
      { key: 'status', label: 'Status', type: 'text', required: true },
    ],
    views: { monthly: { summary: 'm', dateField: 'id', blocks: [] } },
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.template as Template;
})();

let saved: DatasetStore;
let session: DatasetStore;
let store: DatasetStore;

beforeEach(async () => {
  saved = browserStore();
  await saved.clear();
  session = memoryStore();
  store = routedStore(saved, session);
});

describe('retention', () => {
  it('expires only datasets with a day limit that have gone unused past it', () => {
    expect(isExpired(meta('a', { kind: 'days', days: 90 }, NOW - 91 * DAY), NOW)).toBe(true);
    expect(isExpired(meta('b', { kind: 'days', days: 90 }, NOW - 89 * DAY), NOW)).toBe(false);
    expect(isExpired(meta('c', { kind: 'keep' }, NOW - 5000 * DAY), NOW)).toBe(false);
    expect(isExpired(meta('d', { kind: 'session' }, NOW - 5000 * DAY), NOW)).toBe(false);
    expect(expiresAt(meta('a', { kind: 'days', days: 30 }, NOW))).toBe(NOW + 30 * DAY);
    expect(expiresAt(meta('c', { kind: 'keep' }, NOW))).toBeNull();
  });

  it('removes expired datasets and their rows when the app opens, and nothing else', async () => {
    await store.put({ meta: meta('old', { kind: 'days', days: 30 }, NOW - 40 * DAY), rows: [['1']] });
    await store.put({ meta: meta('recent', { kind: 'days', days: 30 }, NOW - 2 * DAY), rows: [['2']] });
    await store.put({ meta: meta('kept', { kind: 'keep' }, NOW - 400 * DAY), rows: [['3']] });

    const removed = await purgeExpired(store, NOW);
    expect(removed.map((m) => m.id)).toEqual(['old']);
    expect((await store.list()).map((m) => m.id).sort()).toEqual(['kept', 'recent']);
    expect(await saved.get('old')).toBeUndefined();
  });

  it('using a dataset restarts its clock', async () => {
    const m = meta('a', { kind: 'days', days: 30 }, NOW - 29 * DAY);
    await store.put({ meta: m, rows: [['1']] });
    await touchDataset(store, m, NOW);
    expect(await purgeExpired(store, NOW + 20 * DAY)).toEqual([]);
  });
});

describe('where datasets live', () => {
  it('never writes a session-only dataset to browser storage', async () => {
    await store.put({ meta: meta('s', { kind: 'session' }, NOW), rows: [['secret']] });
    expect(await saved.list()).toEqual([]);
    expect(await saved.get('s')).toBeUndefined();
    expect((await store.get('s'))?.rows).toEqual([['secret']]);
  });

  it('moves a dataset when its retention changes between saved and session', async () => {
    const m = meta('x', { kind: 'keep' }, NOW);
    await store.put({ meta: m, rows: [['1']] });
    expect(await saved.get('x')).toBeDefined();

    await store.putMeta({ ...m, retention: { kind: 'session' } });
    expect(await saved.get('x')).toBeUndefined();
    expect((await session.get('x'))?.rows).toEqual([['1']]);

    await store.putMeta({ ...m, retention: { kind: 'days', days: 90 } });
    expect(await session.get('x')).toBeUndefined();
    expect((await saved.get('x'))?.meta.retention).toEqual({ kind: 'days', days: 90 });
  });

  it('remove and clear leave nothing behind', async () => {
    await store.put({ meta: meta('a', { kind: 'keep' }, NOW), rows: [['1']] });
    await store.put({ meta: meta('b', { kind: 'session' }, NOW), rows: [['2']] });
    await store.remove('a');
    expect(await saved.list()).toEqual([]);
    await store.clear();
    expect(await store.list()).toEqual([]);
  });
});

describe('saving a file', () => {
  const mapped = (rows: string[][]) => ({ fieldKeys: ['id', 'status'], rows, issues: {} });

  it('creates a dataset, then merges the next file into it', async () => {
    const first = await saveMappedFile(store, {
      template, fileName: 'march.csv', mapped: mapped([['A', 'New'], ['B', 'New']]),
      target: { name: 'Help desk', retention: { kind: 'keep' } }, now: NOW,
    });
    expect(first.meta).toMatchObject({ name: 'Help desk', rowCount: 2, keyField: 'id', retention: { kind: 'keep' } });
    expect(first.summary).toMatchObject({ mode: 'new', added: 2 });

    const second = await saveMappedFile(store, {
      template, fileName: 'april.csv', mapped: mapped([['B', 'Closed'], ['C', 'New']]),
      target: { datasetId: first.meta.id }, now: NOW + DAY,
    });
    expect(second.summary).toMatchObject({ mode: 'merged', added: 1, updated: 1, unchanged: 0, before: 2, after: 3 });
    expect(second.meta.id).toBe(first.meta.id);
    expect(second.meta.lastUsedAt).toBe(NOW + DAY);
    expect(second.meta.merges.map((m) => m.fileName)).toEqual(['april.csv', 'march.csv']);
    expect((await store.get(first.meta.id))?.rows).toEqual([['A', 'New'], ['B', 'Closed'], ['C', 'New']]);
  });

  it('refuses to add to a dataset that has been deleted', async () => {
    await expect(
      saveMappedFile(store, { template, fileName: 'x.csv', mapped: mapped([]), target: { datasetId: 'gone' }, now: NOW }),
    ).rejects.toThrow('no longer exists');
  });
});

describe('backup', () => {
  it('round-trips every dataset, session ones included', async () => {
    await store.put({ meta: meta('a', { kind: 'keep' }, NOW), rows: [['1']] });
    await store.put({ meta: meta('b', { kind: 'session' }, NOW), rows: [['2']] });
    const text = JSON.stringify(await makeBackup(store, NOW));

    await store.clear();
    expect(await restoreBackup(store, parseBackup(text))).toBe(2);
    expect((await store.get('a'))?.rows).toEqual([['1']]);
    expect(await saved.get('b')).toBeUndefined();
    expect((await session.get('b'))?.rows).toEqual([['2']]);
  });

  it('counts a restore as use, so an old backup is not deleted the next time the app opens', async () => {
    const longAgo = NOW - 400 * DAY;
    await store.put({ meta: meta('old', { kind: 'days', days: 90 }, longAgo), rows: [['1']] });
    const text = JSON.stringify(await makeBackup(store, longAgo));
    await store.clear();

    await restoreBackup(store, parseBackup(text), undefined, NOW);
    expect((await store.get('old'))?.meta.lastUsedAt).toBe(NOW);
    expect(await purgeExpired(store, NOW + DAY)).toEqual([]);
    expect(await store.get('old')).toBeDefined();
    // Left unused, it still goes when its own limit runs out.
    expect((await purgeExpired(store, NOW + 91 * DAY)).map((m) => m.id)).toEqual(['old']);
  });

  it('refuses files that are not backups, and damaged ones', () => {
    expect(() => parseBackup('Ticket ID,Subject')).toThrow(BackupError);
    expect(() => parseBackup('{"hello":1}')).toThrow('not a Report Builder backup');
    expect(() => parseBackup('{"format":"report-builder-backup","version":99}')).toThrow('damaged or was made by a newer version');
    const bad = { format: 'report-builder-backup', version: 1, exportedAt: NOW, datasets: [{ meta: meta('a', { kind: 'keep' }, NOW), rows: [['1', 'extra']] }] };
    expect(() => parseBackup(JSON.stringify(bad))).toThrow('rows that do not match its columns');
  });
});
