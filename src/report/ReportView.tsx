import { useEffect, useMemo, useState } from 'react';
import { clearAllTexts, clearText, setScheme, setSetting, setText, textsFor } from '../data/reportState';
import type { StoredDataset } from '../data/store';
import type { Datasets } from '../data/useDatasets';
import { useReportState } from '../data/useReportState';
import { createEngine } from '../engine/evaluate';
import { formatDay } from '../engine/format';
import { periodsBetween } from '../engine/periods';
import { VIEW_LABELS, viewsOf, type Template, type ViewKey } from '../templates/schema';
import { plural } from '../ui/format';
import { Icon } from '../ui/Icon';
import { SchemePicker } from '../ui/SchemePicker';
import { SettingsPanel } from '../ui/SettingsPanel';
import type { Edits } from './EditableText';
import { ReportPage } from './ReportPage';
import { schemeById } from './schemes';
import './report.css';

interface ReportViewProps {
  template: Template;
  view: ViewKey;
  datasetId: string;
  /** The dataset's name, which ties the report's saved edits to it. */
  datasetName: string;
  data: Datasets;
  /** The period to open on, when resuming a report. */
  startPeriod?: number;
  onView: (view: ViewKey) => void;
  onBack: () => void;
}

/** Step 3: the report for one period, with the controls to change its period, look, settings and wording. */
export function ReportView({ template, view, datasetId, datasetName, data, startPeriod, onView, onBack }: ReportViewProps) {
  const [dataset, setDataset] = useState<StoredDataset | null>();
  const [periodStart, setPeriodStart] = useState<number | undefined>(startPeriod);
  const [showSettings, setShowSettings] = useState(false);
  const report = useReportState(template.id, datasetName);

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

  const overrides = report.state?.settings;
  const engine = useMemo(
    () =>
      dataset && overrides
        ? createEngine({ template, viewKey: view, data: { fieldKeys: dataset.meta.fieldKeys, rows: dataset.rows }, settings: overrides })
        : undefined,
    [dataset, template, view, overrides],
  );

  const periods = useMemo(
    () => (engine?.span ? periodsBetween(engine.grain, engine.span.earliest, engine.asOf, engine.yearStart) : []),
    [engine],
  );
  // Start on the latest period that is finished: on 1 December, that is November.
  const fallback = periods.find((p) => !engine!.isPartial(p)) ?? periods[0];
  const period = periods.find((p) => p.start === periodStart) ?? fallback;

  // Remember where the user is, for "Pick up where you left off".
  const { update } = report;
  const ready = report.state !== undefined;
  useEffect(() => {
    if (!ready || !period) return;
    update((state, now) => ({ ...state, last: { view, periodStart: period.start, periodLabel: period.label }, updatedAt: now }));
  }, [ready, view, period?.start, period?.label, update]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const scheme = schemeById(report.state?.scheme ?? template.defaultScheme);
  const texts = report.state && period ? textsFor(report.state, view, period.start) : {};
  const editCount = Object.keys(texts).length;
  const edits: Edits = {
    editable: true,
    texts,
    setText: (id, text, auto) => period && update((state, now) => setText(state, view, period.start, id, text, auto, now)),
    clearText: (id) => period && update((state, now) => clearText(state, view, period.start, id, now)),
  };
  const changedSettings = Object.keys(overrides ?? {}).length;

  return (
    <main className="wrap wrap-report">
      <div className="review">
        <div className="review-page">
          {!engine && <p className="muted">Building the report…</p>}
          {engine && !period && (
            <div className="notice notice-bad" role="alert">
              <Icon name="alert" />
              <span>None of the rows in this data has a date the report can use, so there is no period to show.</span>
            </div>
          )}
          {engine && period && <ReportPage engine={engine} period={period} scheme={scheme} edits={edits} />}
        </div>

        <aside className="rail" aria-label="Report controls">
          <section className="rail-section">
            <h2>Period</h2>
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
            {dataset && engine && (
              <span className="muted small" data-testid="report-source">
                {dataset.meta.name} · {plural(dataset.meta.rowCount, 'row', 'rows')} · data through {formatDay(engine.asOf)}
              </span>
            )}
          </section>

          <section className="rail-section">
            <h2>Colours</h2>
            <SchemePicker
              current={scheme}
              onChange={(next) => update((state, now) => setScheme(state, next.id === (template.defaultScheme ?? 'default') ? undefined : next.id, now))}
            />
          </section>

          {template.settings.length > 0 && (
            <section className="rail-section">
              <h2>Targets and rules</h2>
              <button type="button" className="btn" disabled={!engine} onClick={() => setShowSettings(true)}>
                Change targets and rules
              </button>
              {changedSettings > 0 && (
                <span className="muted small" data-testid="settings-changed">
                  {plural(changedSettings, 'setting', 'settings')} changed from the defaults.
                </span>
              )}
            </section>
          )}

          <section className="rail-section">
            <h2>Wording</h2>
            <span className="muted small">Click any text on the page to change it. Figures, charts and tables come from the data.</span>
            {editCount > 0 && period && (
              <div className="row">
                <span className="small" data-testid="edit-count">
                  {plural(editCount, 'edit', 'edits')} in {period.label}
                </span>
                <button type="button" className="link-button" onClick={() => update((state, now) => clearAllTexts(state, view, period.start, now))}>
                  Reset all wording
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>

      {showSettings && engine && (
        <SettingsPanel
          template={template}
          engine={engine}
          overrides={overrides ?? {}}
          onChange={(setting, value) => update((state, now) => setSetting(state, setting.key, value, setting.default, now))}
          onClose={() => setShowSettings(false)}
        />
      )}

      <div className="foot">
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <div className="row">
          <span className="muted small">Export is the next part to be built.</span>
          <button type="button" className="btn btn-primary" disabled>
            Export
          </button>
        </div>
      </div>
    </main>
  );
}
