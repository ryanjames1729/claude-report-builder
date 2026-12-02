import { openDB, type IDBPDatabase } from 'idb';
import type { Value } from './coerce';
import type { MergeSummary } from './merge';

/** How long a dataset stays. "session" datasets are never written to browser storage. */
export type Retention = { kind: 'keep' } | { kind: 'session' } | { kind: 'days'; days: number };

export interface MergeRecord extends MergeSummary {
  at: number;
  fileName: string;
}

export interface DatasetMeta {
  id: string;
  name: string;
  templateId: string;
  /** Keys of the template fields stored; the columns of every row follow this order. */
  fieldKeys: string[];
  /** The field later files are matched on, or null when there is none. */
  keyField: string | null;
  rowCount: number;
  /** Rough size of the stored rows, in bytes. */
  bytes: number;
  createdAt: number;
  lastUsedAt: number;
  retention: Retention;
  /** The most recent files added, newest first. */
  merges: MergeRecord[];
}

export interface StoredDataset {
  meta: DatasetMeta;
  rows: Value[][];
}

/** Where datasets live. One implementation writes to the browser; one keeps them in memory. */
export interface DatasetStore {
  list(): Promise<DatasetMeta[]>;
  get(id: string): Promise<StoredDataset | undefined>;
  put(dataset: StoredDataset): Promise<void>;
  putMeta(meta: DatasetMeta): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export const DB_NAME = 'report-builder';
const DB_VERSION = 2;
const METAS = 'datasets';
const ROWS = 'rows';
/** Saved report edits: text, settings and colour scheme. See reportState.ts. */
export const REPORTS = 'reports';

let opened: Promise<IDBPDatabase> | undefined;

/** The app's one database in this browser. Each version adds what the one before lacked. */
export function openDatabase(): Promise<IDBPDatabase> {
  return (opened ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore(METAS, { keyPath: 'id' });
        database.createObjectStore(ROWS);
      }
      if (oldVersion < 2) database.createObjectStore(REPORTS, { keyPath: 'id' });
    },
  }));
}

/** Datasets kept in this browser's own storage (IndexedDB), on this computer only. */
export function browserStore(): DatasetStore {
  const db = openDatabase;

  return {
    async list() {
      return (await db()).getAll(METAS);
    },
    async get(id) {
      const tx = (await db()).transaction([METAS, ROWS]);
      const [meta, rows] = await Promise.all([tx.objectStore(METAS).get(id), tx.objectStore(ROWS).get(id)]);
      await tx.done;
      return meta && rows ? { meta, rows } : undefined;
    },
    async put({ meta, rows }) {
      const tx = (await db()).transaction([METAS, ROWS], 'readwrite');
      await Promise.all([tx.objectStore(METAS).put(meta), tx.objectStore(ROWS).put(rows, meta.id), tx.done]);
    },
    async putMeta(meta) {
      await (await db()).put(METAS, meta);
    },
    async remove(id) {
      const tx = (await db()).transaction([METAS, ROWS], 'readwrite');
      await Promise.all([tx.objectStore(METAS).delete(id), tx.objectStore(ROWS).delete(id), tx.done]);
    },
    async clear() {
      const tx = (await db()).transaction([METAS, ROWS], 'readwrite');
      await Promise.all([tx.objectStore(METAS).clear(), tx.objectStore(ROWS).clear(), tx.done]);
    },
  };
}

/** Datasets held in memory only. They are gone when the tab closes or reloads. */
export function memoryStore(): DatasetStore {
  const data = new Map<string, StoredDataset>();
  return {
    async list() {
      return [...data.values()].map((d) => d.meta);
    },
    async get(id) {
      return data.get(id);
    },
    async put(dataset) {
      data.set(dataset.meta.id, dataset);
    },
    async putMeta(meta) {
      const current = data.get(meta.id);
      if (current) data.set(meta.id, { meta, rows: current.rows });
    },
    async remove(id) {
      data.delete(id);
    },
    async clear() {
      data.clear();
    },
  };
}

/**
 * Sends each dataset to the right place by its retention: "session" datasets to memory,
 * everything else to browser storage. Changing a dataset's retention moves it.
 */
export function routedStore(saved: DatasetStore, session: DatasetStore): DatasetStore {
  const home = (retention: Retention) => (retention.kind === 'session' ? session : saved);
  const other = (retention: Retention) => (retention.kind === 'session' ? saved : session);

  return {
    async list() {
      const all = [...(await saved.list()), ...(await session.list())];
      return all.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    },
    async get(id) {
      return (await saved.get(id)) ?? (await session.get(id));
    },
    async put(dataset) {
      await other(dataset.meta.retention).remove(dataset.meta.id);
      await home(dataset.meta.retention).put(dataset);
    },
    async putMeta(meta) {
      const elsewhere = await other(meta.retention).get(meta.id);
      if (elsewhere) {
        await home(meta.retention).put({ meta, rows: elsewhere.rows });
        await other(meta.retention).remove(meta.id);
      } else {
        await home(meta.retention).putMeta(meta);
      }
    },
    async remove(id) {
      await Promise.all([saved.remove(id), session.remove(id)]);
    },
    async clear() {
      await Promise.all([saved.clear(), session.clear()]);
    },
  };
}

export function sizeOf(rows: Value[][]): number {
  return JSON.stringify(rows).length;
}
