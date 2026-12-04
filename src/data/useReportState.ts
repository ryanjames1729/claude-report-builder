import { useCallback, useEffect, useRef, useState } from 'react';
import { browserReportStore, emptyReport, reportId, type ReportState } from './reportState';

/** One store of report edits for the life of the tab. */
export const reportStore = browserReportStore();

/**
 * Report edits for data held "this session only". Like that data, they live in memory and
 * are gone when the tab is reloaded or closed: nothing about the report is written to the browser.
 */
const sessionReports = new Map<string, ReportState>();

export function clearSessionReports(): void {
  sessionReports.clear();
}

export interface ReportStateHandle {
  /** Undefined until the saved state has been read. */
  state: ReportState | undefined;
  /** Applies a change and saves it. */
  update(change: (state: ReportState, now: number) => ReportState): void;
}

/**
 * The edits for one report (a report type and a dataset name). For saved data, every change
 * is written to browser storage as it is made, so closing the tab loses nothing. For data held
 * for the session only, the edits are held the same way and nothing is written.
 */
export function useReportState(templateId: string, datasetName: string, sessionOnly: boolean): ReportStateHandle {
  const id = reportId(templateId, datasetName);
  const [state, setState] = useState<ReportState>();
  const latest = useRef<ReportState | undefined>(undefined);
  const inMemory = useRef(sessionOnly);
  inMemory.current = sessionOnly;

  useEffect(() => {
    let live = true;
    setState(undefined);
    latest.current = undefined;
    void reportStore
      .get(id)
      .catch(() => undefined)
      .then((saved) => {
        if (!live) return;
        const held = sessionReports.get(id);
        const next = held ?? saved ?? emptyReport(templateId, datasetName, Date.now());
        if (sessionOnly) {
          // Edits saved while this data was kept move into memory with it.
          sessionReports.set(id, next);
          if (saved) void reportStore.remove(id).catch(() => undefined);
        } else if (held) {
          // The data is now kept, so its edits are too.
          sessionReports.delete(id);
          void reportStore.put(held).catch(() => undefined);
        }
        latest.current = next;
        setState(next);
      });
    return () => {
      live = false;
    };
  }, [id, templateId, datasetName, sessionOnly]);

  const update = useCallback<ReportStateHandle['update']>((change) => {
    if (!latest.current) return;
    const next = change(latest.current, Date.now());
    latest.current = next;
    setState(next);
    if (inMemory.current) {
      sessionReports.set(next.id, next);
      return;
    }
    // If the browser will not store it (a private window, say), the edit still holds for this visit.
    void reportStore.put(next).catch(() => undefined);
  }, []);

  return { state, update };
}
