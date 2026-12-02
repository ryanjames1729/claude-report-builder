import { useEffect, useMemo, useState } from 'react';
import type { StoredDataset } from '../data/store';
import type { Datasets } from '../data/useDatasets';
import { createEngine } from '../engine/evaluate';
import { formatDay } from '../engine/format';
import { periodsBetween } from '../engine/periods';
import { VIEW_LABELS, viewsOf, type Template, type ViewKey } from '../templates/schema';
import { plural } from '../ui/format';
import { Icon } from '../ui/Icon';
import { ReportPage } from './ReportPage';
import './report.css';

interface ReportViewProps {
  template: Template;
  view: ViewKey;
  datasetId: string;
  data: Datasets;
  onView: (view: ViewKey) => void;
  onBack: () => void;
}

/** Step 3: the report for one period, with the controls to change the period and the view. */
export function ReportView({ template, view, datasetId, data, onView, onBack }: ReportViewProps) {
  const [dataset, setDataset] = useState<StoredDataset | null>();
  const [periodStart, setPeriodStart] = useState<number>();

  useEffect(() => {
    let live = true;
    setDataset(undefined);
    void data.open(datasetId).then((stored) => {
      if (live) setDataset(stored ?? null);
    });
    return () => {
      live = false;
    };
    // The data object changes identity on every render; the id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId]);

  const engine = useMemo(
    () =>
      dataset ? createEngine({ template, viewKey: view, data: { fieldKeys: dataset.meta.fieldKeys, rows: dataset.rows } }) : undefined,
    [dataset, template, view],
  );

  const periods = useMemo(
    () => (engine?.span ? periodsBetween(engine.grain, engine.span.earliest, engine.asOf, engine.yearStart) : []),
    [engine],
  );
  // Start on the latest period that is finished: on 1 December, that is November.
  const fallback = periods.find((p) => !engine!.isPartial(p)) ?? periods[0];
  const period = periods.find((p) => p.start === periodStart) ?? fallback;

  if (dataset === null) {
    return (
      <main className="wrap">
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" />
          <span>That data is no longer stored. Go back and add the file again.</span>
        </div>
        <div className="foot">
          <button type="button" className="btn" onClick={onBack}>
            Back
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="wrap wrap-report">
      <div className="report-controls">
        <div className="row">
          <div className="segmented" role="group" aria-label="Period size">
            {viewsOf(template).map((v) => (
              <button key={v} type="button" aria-pressed={v === view} onClick={() => onView(v)}>
                {VIEW_LABELS[v]}
              </button>
            ))}
          </div>
          {period && (
            <select
              className="period-select"
              aria-label="Report period"
              value={period.start}
              onChange={(event) => setPeriodStart(Number(event.target.value))}
            >
              {periods.map((p) => (
                <option key={p.start} value={p.start}>
                  {p.label}
                  {engine!.isPartial(p) ? ' (so far)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
        {dataset && engine && (
          <span className="muted small" data-testid="report-source">
            {dataset.meta.name} · {plural(dataset.meta.rowCount, 'row', 'rows')} · data through {formatDay(engine.asOf)}
          </span>
        )}
      </div>

      {!engine && <p className="muted">Building the report…</p>}

      {engine && !period && (
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" />
          <span>None of the rows in this data has a date the report can use, so there is no period to show.</span>
        </div>
      )}

      {engine && period && <ReportPage engine={engine} period={period} />}

      <div className="foot">
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <div className="row">
          <span className="muted small">Editing and export are the next parts to be built.</span>
          <button type="button" className="btn btn-primary" disabled>
            Export
          </button>
        </div>
      </div>
    </main>
  );
}
