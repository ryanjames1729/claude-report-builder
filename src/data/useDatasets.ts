import { useCallback, useEffect, useState } from 'react';
import { backupFileName, makeBackup, parseBackup, restoreBackup } from './backup';
import { saveMappedFile, touchDataset, type SaveRequest, type SaveResult } from './datasets';
import { purgeExpired } from './retention';
import { clearSessionReports, reportStore } from './useReportState';
import { browserStore, memoryStore, routedStore, type DatasetMeta, type Retention, type StoredDataset } from './store';

// One store for the life of the tab. The session part lives in memory and is gone on reload.
const store = routedStore(browserStore(), memoryStore());

export interface Datasets {
  /** False until the saved datasets have been read. */
  ready: boolean;
  datasets: DatasetMeta[];
  /** Datasets removed when the app opened because they had gone unused past their limit. */
  removedOnOpen: DatasetMeta[];
  save(request: SaveRequest): Promise<SaveResult>;
  /** Reads a dataset's rows for a report, and marks it as used now. */
  open(id: string): Promise<StoredDataset | undefined>;
  remove(id: string): Promise<void>;
  /** Removes every dataset and every saved report edit. */
  removeAll(): Promise<void>;
  setRetention(meta: DatasetMeta, retention: Retention): Promise<void>;
  /** Builds a backup of everything and hands it to the browser as a download. */
  downloadBackup(): Promise<void>;
  /** Restores a backup file. Returns how many datasets it held. */
  restore(file: File): Promise<number>;
}

export function useDatasets(): Datasets {
  const [ready, setReady] = useState(false);
  const [datasets, setDatasets] = useState<DatasetMeta[]>([]);
  const [removedOnOpen, setRemovedOnOpen] = useState<DatasetMeta[]>([]);

  const refresh = useCallback(async () => setDatasets(await store.list()), []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const removed = await purgeExpired(store, Date.now());
      const list = await store.list();
      if (!live) return;
      if (removed.length) setRemovedOnOpen(removed);
      setDatasets(list);
      setReady(true);
    })();
    return () => {
      live = false;
    };
  }, []);

  return {
    ready,
    datasets,
    removedOnOpen,
    async save(request) {
      const result = await saveMappedFile(store, request);
      // Ask the browser not to clear saved data when disk space runs low. It may say no.
      if (result.meta.retention.kind !== 'session') void navigator.storage?.persist?.().catch(() => false);
      await refresh();
      return result;
    },
    async open(id) {
      const stored = await store.get(id);
      if (!stored) return undefined;
      const meta = await touchDataset(store, stored.meta, Date.now());
      await refresh();
      return { meta, rows: stored.rows };
    },
    async remove(id) {
      await store.remove(id);
      await refresh();
    },
    async removeAll() {
      await store.clear();
      await reportStore.clear().catch(() => undefined);
      clearSessionReports();
      await refresh();
    },
    async setRetention(meta, retention) {
      await store.putMeta({ ...meta, retention });
      await refresh();
    },
    async downloadBackup() {
      const now = Date.now();
      const blob = new Blob([JSON.stringify(await makeBackup(store, now, reportStore))], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName(now);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    async restore(file) {
      const restored = await restoreBackup(store, parseBackup(await file.text()), reportStore);
      await refresh();
      return restored;
    },
  };
}
