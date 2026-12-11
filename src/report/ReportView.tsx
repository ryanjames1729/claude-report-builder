import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addQuestion, clearAllTexts, clearText, questionsOf, removeQuestion, setQuestionMetric, setQuestionText, setScheme, setSetting, setText, textsFor,
} from '../data/reportState';
import type { StoredDataset } from '../data/store';
import type { Datasets } from '../data/useDatasets';
import { useReportState } from '../data/useReportState';
import { createEngine, type Engine } from '../engine/evaluate';
import { formatDay } from '../engine/format';
import { periodsBetween } from '../engine/periods';
import { askable } from '../engine/questions';
import { unmatchedValues } from '../engine/unmatched';
import { exportHtml } from '../export/html';
import { viewLabel, viewsOf, type Template, type ViewKey } from '../templates/schema';
import { ExportBar } from '../ui/ExportBar';
import { listOf, plural } from '../ui/format';
import { Icon } from '../ui/Icon';
import { QuestionsPanel } from '../ui/QuestionsPanel';
import { SchemePicker } from '../ui/SchemePicker';
import { SettingsPanel } from '../ui/SettingsPanel';
import { ruleDrafter } from './drafter';
import type { Edits } from './EditableText';
import { ReportPage } from './ReportPage';
import { schemeById } from './schemes';
import './page.css';
import './review.css';
import '../export/print.css';

interface ReportViewProps {
  template: Template;
  view: ViewKey;
  datasetId: string;
  /** The dataset's name, which ties the report's saved edits to it. */
  datasetName: string;
  data: Datasets;
  /** The period to open on, when resuming a report. */
  startPeriod?: number;
  /** True on step 4: the page is shown as it will be exported, with the export controls beside it. */
  exporting: boolean;
  onView: (view: ViewKey) => void;
  onBack: () => void;
  onExport: () => void;
  onReview: () => void;
}

/** How many unmatched values the rail names before it says "and N more". */
const UNMATCHED_SHOWN = 5;
/** Text for a CSS `content` string. */
/** A real moment as the clock time it was here, held the way dates from files are. */
const clockTime = (at: number) => at - new Date(at).getTimezoneOffset() * 60_000;
/** How far the figures run, for the rail and the printed footer. */
const through = (engine: Engine) => `${!engine.undated ? 'data through' : engine.datedByFile ? 'latest dated' : 'no dates, loaded'} ${formatDay(engine.asOf)}`;
const cssString = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;

/**
 * Steps 3 and 4. Review shows the report for one period with the controls to change its
 * period, look, settings and wording. Export shows the same page as it will leave the app.
 */
export function ReportView({ template, view, datasetId, datasetName, data, startPeriod, exporting, onView, onBack, onExport, onReview }: ReportViewProps) {
  const page = useRef<HTMLElement>(null);
  const [headline, setHeadline] = useState('');
  const [dataset, setDataset] = useState<StoredDataset | null>();
  const [periodStart, setPeriodStart] = useState<number | undefined>(startPeriod);
  const [showSettings, setShowSettings] = useState(false);
  // Data held for this session only leaves nothing behind, so its report is not saved either.
  // If the data cannot be found, nothing is saved.
  const sessionOnly = (data.datasets.find((meta) => meta.id === datasetId)?.retention.kind ?? 'session') === 'session';
  const report = useReportState(template.id, datasetName, sessionOnly);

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
        ? createEngine({
            template,
            viewKey: view,
            data: { fieldKeys: dataset.meta.fieldKeys, rows: dataset.rows },
            settings: overrides,
            loadedAt: clockTime(dataset.meta.merges[0]?.at ?? dataset.meta.createdAt),
          })
        : undefined,
    [dataset, template, view, overrides],
  );

  const periods = useMemo(
    () => (engine?.reach ? periodsBetween(engine.grain, engine.reach.start, engine.reach.end - 1, engine.yearStart) : []),
    [engine],
  );
  // A monthly report starts on the latest month that is finished: on 1 December, that is November.
  // A quarterly or annual one starts on the latest period, to date.
  // With no whole month, it is the latest month that has ended, even if the file began partway through it.
  const ended = (p: (typeof periods)[number]) => engine!.coverage(p)?.end === p.end;
  const fallback =
    (engine?.grain === 'month' ? (periods.find((p) => !engine.isPartial(p)) ?? periods.find(ended)) : undefined) ?? periods[0];
  const period = periods.find((p) => p.start === periodStart) ?? fallback;

  // Remember where the user is, for "Pick up where you left off".
  const { update } = report;
  const ready = report.state !== undefined;
  useEffect(() => {
    if (!ready || !period) return;
    update((state, now) => ({ ...state, last: { view, periodStart: period.start, periodLabel: period.label }, updatedAt: now }));
  }, [ready, view, period?.start, period?.label, update]); // eslint-disable-line react-hooks/exhaustive-deps

  // The headline as it stands on the page, edits included. It names the printed footer, the PDF and the exported file.
  useEffect(() => {
    setHeadline(page.current?.querySelector('h1')?.textContent ?? '');
  });
  // Moving between Review and Export starts at the top of the page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [exporting]);
  useEffect(() => {
    if (!exporting || !headline) return;
    const before = document.title;
    // Browsers offer the page title as the PDF's file name.
    document.title = headline;
    return () => {
      document.title = before;
    };
  }, [exporting, headline]);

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
    editable: !exporting,
    texts,
    setText: (id, text, auto) => period && update((state, now) => setText(state, view, period.start, id, text, auto, now)),
    clearText: (id) => period && update((state, now) => clearText(state, view, period.start, id, now)),
  };
  const changedSettings = Object.keys(overrides ?? {}).length;
  // Values the rules have not met yet, such as a grade written a new way.
  const unmatched = useMemo(() => (engine ? unmatchedValues(engine) : []), [engine]);
  const questions = questionsOf(report.state);
  // A view that cannot be built from this file has no figures to answer from.
  const answerable = engine && period && (template.views[view]?.needs ?? []).every((field) => engine.hasField(field));
  const figures = answerable ? askable(engine, period) : [];
  const answers = answerable ? questions.map((question) => ruleDrafter.answer(question, engine, period)) : [];

  return (
    <main className="wrap wrap-report">
      {engine && headline && (
        // The running footer of each printed page. Page numbers are added on the other side by print.css.
        <style>{`@page { @bottom-left { content: ${cssString(`${headline} · ${through(engine)}`)}; font: 500 11px 'Plus Jakarta Sans', system-ui, sans-serif; color: #4a5564; } }`}</style>
      )}
      <div className="review">
        <div className="review-page">
          {exporting && engine && period && (
            <p className="export-note muted small">This is the page as it will be exported. To change it, go back to Review.</p>
          )}
          {!engine && <p className="muted">Building the report…</p>}
          {engine && !period && (
            <div className="notice notice-bad" role="alert">
              <Icon name="alert" />
              <span>None of the rows in this data has a date the report can use, so there is no period to show.</span>
            </div>
          )}
          {engine && period && <ReportPage engine={engine} period={period} scheme={scheme} edits={edits} questions={questions} pageRef={page} />}
        </div>

        {exporting ? (
          <aside className="rail" aria-label="Export">
            <ExportBar
              summary={[engine?.undated ? undefined : period?.label, `${scheme.name} colours`, editCount > 0 ? plural(editCount, 'edit', 'edits') : 'no edits'].filter(Boolean).join(' · ')}
              onPrint={() => window.print()}
              onHtml={async () => {
                if (page.current) await exportHtml(page.current, headline || template.name);
              }}
              onBackToReview={onReview}
            />
          </aside>
        ) : (
        <aside className="rail" aria-label="Report controls">
          <section className="rail-section">
            <h2>Period</h2>
            <div className="segmented" role="group" aria-label="Period size">
              {viewsOf(template).map((v) => (
                <button key={v} type="button" aria-pressed={v === view} onClick={() => onView(v)}>
                  {viewLabel(template, v)}
                </button>
              ))}
            </div>
            {period && !engine?.undated && (
              <select
                className="period-select"
                aria-label="Report period"
                value={period.start}
                onChange={(event) => setPeriodStart(Number(event.target.value))}
              >
                {periods.map((p) => (
                  <option key={p.start} value={p.start}>
                    {p.label}
                    {engine!.isPartial(p) ? (p.end > engine!.reach!.end ? ' (so far)' : ' (part)') : ''}
                  </option>
                ))}
              </select>
            )}
            {dataset && engine && (
              <span className="muted small" data-testid="report-source">
                {dataset.meta.name} · {plural(dataset.meta.rowCount, 'row', 'rows')} · {through(engine)}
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

          <QuestionsPanel
            questions={questions}
            answers={answers}
            figures={figures}
            disabled={!answerable}
            onAdd={(text) => update((state, now) => addQuestion(state, text, now))}
            onReword={(id, text) => update((state, now) => setQuestionText(state, id, text, now))}
            onFigure={(id, metric) => update((state, now) => setQuestionMetric(state, id, metric, now))}
            onRemove={(id) => update((state, now) => removeQuestion(state, id, now))}
          />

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
              {unmatched.map((u) => (
                <span key={u.setting} className="small asked-note" role="status" data-testid="unmatched-note">
                  {plural(u.rows, 'row has', 'rows have')} a value under “{u.label}” that no rule in “{u.rules}” matches:{' '}
                  {listOf([...u.values.slice(0, UNMATCHED_SHOWN).map((value) => `“${value}”`), ...(u.values.length > UNMATCHED_SHOWN ? [`${u.values.length - UNMATCHED_SHOWN} more`] : [])])}
                  . Add {u.values.length === 1 ? 'it' : 'them'} there under Change targets and rules.
                </span>
              ))}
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
        )}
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
        <button type="button" className="btn" onClick={exporting ? onReview : onBack}>
          Back
        </button>
        {!exporting && (
          <button type="button" className="btn btn-primary" disabled={!engine || !period} onClick={onExport}>
            Export
            <Icon name="arrow" />
          </button>
        )}
      </div>
    </main>
  );
}
