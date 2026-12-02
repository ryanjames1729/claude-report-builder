import { useCallback, useEffect, useRef, useState } from 'react';
import { browserReportStore, emptyReport, reportId, type ReportState } from './reportState';

/** One store of report edits for the life of the tab. */
export const reportStore = browserReportStore();

export interface ReportStateHandle {
  /** Undefined until the saved state has been read. */
  state: ReportState | undefined;
  /** Applies a change and saves it. */
  update(change: (state: ReportState, now: number) => ReportState): void;
}

/**
 * The saved edits for one report (a report type and a dataset name). Every change is
 * written to browser storage as it is made, so closing the tab loses nothing.
 */
export function useReportState(templateId: string, datasetName: string): ReportStateHandle {
  const id = reportId(templateId, datasetName);
  const [state, setState] = useState<ReportState>();
  const latest = useRef<ReportState | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setState(undefined);
    latest.current = undefined;
    void reportStore
      .get(id)
      .catch(() => undefined)
      .then((saved) => {
        if (!live) return;
        const next = saved ?? emptyReport(templateId, datasetName, Date.now());
        latest.current = next;
        setState(next);
      });
    return () => {
      live = false;
    };
  }, [id, templateId, datasetName]);

  const update = useCallback<ReportStateHandle['update']>((change) => {
    if (!latest.current) return;
    const next = change(latest.current, Date.now());
    latest.current = next;
    setState(next);
    // If the browser will not store it (a private window, say), the edit still holds for this visit.
    void reportStore.put(next).catch(() => undefined);
  }, []);

  return { state, update };
}
