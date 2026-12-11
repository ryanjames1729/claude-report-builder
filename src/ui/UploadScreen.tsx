import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { wouldReplace, type SaveResult } from '../data/datasets';
import { applyMapping, autoMatch, missingRequired, unusableRequired, type Mapping } from '../data/mapping';
import type { FileAsRead } from '../data/combine';
import { loadFile, type LoadedFile, type ParsedSheet } from '../data/parse';
import type { Datasets } from '../data/useDatasets';
import { viewLabel, viewsOf, type Template, type ViewKey } from '../templates/schema';
import { KeepChoice, SavedData, SavedSummary, type Target } from './DatasetScreen';
import { describeTabs, plural, showCell } from './format';
import { Icon } from './Icon';
import { ColumnMatching } from './MappingScreen';

const PREVIEW_ROWS = 8;

function readTime(ms: number): string {
  return ms < 950 ? 'under a second' : `${(ms / 1000).toFixed(1)} seconds`;
}

function Preview({ sheet }: { sheet: ParsedSheet }) {
  const rows = sheet.rows.slice(0, PREVIEW_ROWS);
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="First rows of your file">
      <table className="preview">
        <thead>
          <tr>
            {sheet.columns.map((column) => (
              <th key={column} scope="col" title={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => {
                const text = showCell(cell);
                const kind = cell === null ? 'is-empty' : typeof cell === 'number' ? 'is-number' : undefined;
                return (
                  <td key={c} className={kind} title={text.length > 30 ? text : undefined}>
                    {cell === null ? '—' : text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface UploadScreenProps {
  template: Template;
  view: ViewKey;
  /** Report types that read other exports of the same thing, this one included. A file picks between them. */
  family: Template[];
  /** The name they share on step 1, when there is more than one. */
  familyName: string | undefined;
  /** Reads the file as another member of the family. */
  onTemplate: (template: Template) => void;
  data: Datasets;
  /** The file as this report type reads it. */
  loaded: FileAsRead | undefined;
  sheetIndex: number;
  onLoaded: (file: LoadedFile | undefined) => void;
  onSheet: (index: number) => void;
  onBack: () => void;
  /** Moves on to the report, built from the given saved dataset. */
  onBuild: (datasetId: string) => void;
}

/** Step 2: add a file, match its columns, choose how long to keep it, and save. */
export function UploadScreen({
  template,
  view,
  family,
  familyName,
  onTemplate,
  data,
  loaded,
  sheetIndex,
  onLoaded,
  onSheet,
  onBack,
  onBuild,
}: UploadScreenProps) {
  const input = useRef<HTMLInputElement>(null);
  const sheetSelectId = useId();
  const formatSelectId = useId();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string>();
  const [mapping, setMapping] = useState<Mapping>({});
  const [target, setTarget] = useState<Target>();
  const [saved, setSaved] = useState<SaveResult & { fileName: string }>();

  const sheet = loaded?.sheets[sheetIndex];
  // Which tabs were read as one set of rows. Not worth saying for a file that is one tab or one CSV.
  const tabs = useMemo(
    () => (loaded?.joined && loaded.joined.used.length + loaded.joined.leftOut.length > 1 ? describeTabs(loaded.joined) : undefined),
    [loaded],
  );
  const empty = sheet !== undefined && sheet.rows.length === 0;
  // What the preview shows. A report type that reads only its own columns from a workbook shows
  // only the columns matched so far when its tabs had to be offered as they are: the rest may
  // hold a name or a note that the report has no field for.
  const peek = useMemo(() => {
    if (!sheet || !template.everyTab || loaded?.joined) return sheet;
    const kept = [...new Set(Object.values(mapping).filter((column): column is number => column !== null && column < sheet.columns.length))].sort((x, y) => x - y);
    if (kept.length === 0) return undefined;
    return { ...sheet, columns: kept.map((column) => sheet.columns[column]), rows: sheet.rows.map((row) => kept.map((column) => row[column] ?? null)) };
  }, [sheet, template, loaded, mapping]);
  const existing = useMemo(
    () => data.datasets.filter((meta) => meta.templateId === template.id),
    [data.datasets, template.id],
  );
  // Before a file is added, saved data of any member can be opened: the report follows the data.
  const savedForFamily = useMemo(
    () => data.datasets.filter((meta) => family.some((member) => member.id === meta.templateId)),
    [data.datasets, family],
  );

  // A new file, sheet or report type starts the matching again from the column names.
  useEffect(() => {
    setMapping(sheet ? autoMatch(template.fields, sheet.columns) : {});
    setSaved(undefined);
  }, [sheet, template]);

  // Default destination: the saved dataset if there is exactly one, otherwise a new one.
  const defaultTarget = useMemo<Target>(
    () =>
      existing.length === 1
        ? { kind: 'existing', datasetId: existing[0].id }
        : {
            kind: 'new',
            name: template.datasetName ?? template.name,
            retention: { kind: template.defaultRetention },
          },
    [existing, template],
  );
  const chosen = target ?? defaultTarget;
  const chosenStillExists = chosen.kind === 'new' || existing.some((meta) => meta.id === chosen.datasetId);
  const effective = chosenStillExists ? chosen : defaultTarget;

  const mapped = useMemo(
    () => (sheet ? applyMapping(template.fields, mapping, sheet) : undefined),
    [sheet, mapping, template],
  );
  const missing = missingRequired(template.fields, mapping);
  const unusable = mapped ? unusableRequired(template.fields, mapped) : [];

  const targetMeta = effective.kind === 'existing' ? existing.find((m) => m.id === effective.datasetId) : undefined;
  const replaceWarning =
    targetMeta && mapped && wouldReplace(template, targetMeta, mapped.fieldKeys)
      ? `This report has no column that tells one row from another in this file, so its rows cannot be matched to the ${plural(targetMeta.rowCount, 'row', 'rows')} already saved. Saving will replace them.`
      : undefined;

  const nameMissing = effective.kind === 'new' && effective.name.trim() === '';
  const nameTaken =
    effective.kind === 'new' && existing.some((meta) => meta.name.trim().toLowerCase() === effective.name.trim().toLowerCase());
  const canSave = Boolean(
    sheet && mapped && !empty && missing.length === 0 && unusable.length === 0 && !nameMissing && !nameTaken && !busy,
  );

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      onLoaded(await loadFile(file));
    } catch (e) {
      setError(
        e instanceof Error && e.name === 'UnsupportedFileError'
          ? e.message
          : `"${file.name}" could not be read. Check that it is a CSV or Excel (.xlsx) file and try again.`,
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    void read(event.dataTransfer.files[0]);
  }

  async function save() {
    if (!loaded || !mapped || !canSave) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await data.save({
        template,
        fileName: loaded.fileName,
        mapped,
        target:
          effective.kind === 'existing'
            ? { datasetId: effective.datasetId }
            : { name: effective.name.trim(), retention: effective.retention },
        now: Date.now(),
      });
      setSaved({ ...result, fileName: loaded.fileName });
      setTarget(undefined);
    } catch {
      setError(
        'This browser would not save the data. It may be in a private window or out of space. "This session only" still works.',
      );
    } finally {
      setBusy(false);
    }
  }

  function addAnother() {
    setSaved(undefined);
    onLoaded(undefined);
  }

  return (
    <main className="wrap">
      <div className="head">
        <span className="tag tag-accent" data-testid="report-type">
          {/* Until a file says which member this is, the family's own name is the honest label. */}
          {familyName && !loaded && !saved && template.id === family[0].id ? familyName : template.name} ·{' '}
          {viewLabel(template, view)}
        </span>
        <h1>Add your data</h1>
        <p className="lead">
          Your file is read here in the browser. Check the column matches, choose how long to keep it, and continue.
        </p>
      </div>

      {!loaded && !saved && data.ready && <SavedData datasets={savedForFamily} onUse={onBuild} />}

      {saved ? (
        <SavedSummary meta={saved.meta} summary={saved.summary} fileName={saved.fileName} onAddAnother={addAnother} />
      ) : (
        <section className="card" aria-labelledby="file-heading">
          <h2 id="file-heading">{existing.length && !loaded ? 'Add a newer file' : 'Your file'}</h2>
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,.tsv,.txt"
            className="visually-hidden"
            aria-label="Choose a CSV or Excel file"
            onChange={(event) => void read(event.target.files?.[0])}
          />

          {!loaded && (
            <div
              className={over ? 'drop is-over' : 'drop'}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
            >
              <strong>{busy ? 'Reading your file…' : 'Drop a CSV or Excel file here'}</strong>
              <span className="muted small">It is read on this computer and not uploaded. One file at a time.</span>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>
                <Icon name="upload" />
                Choose a file
              </button>
            </div>
          )}

          {loaded && sheet && (
            <div className="file" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
              <span className="file-icon" aria-hidden="true">
                <Icon name="file" />
              </span>
              <div className="grow">
                <h3 className="file-name">{loaded.fileName}</h3>
                <span className="muted small" data-testid="file-summary">
                  {plural(sheet.rows.length, 'row', 'rows')} · {plural(sheet.columns.length, 'column', 'columns')} ·
                  read in {readTime(loaded.elapsedMs)}
                </span>
              </div>
              <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
                {busy ? 'Reading…' : 'Replace'}
              </button>
            </div>
          )}

          {loaded && loaded.sheets.length > 1 && (
            <label className="field" htmlFor={sheetSelectId}>
              This workbook has {loaded.sheets.length} sheets. Which one holds the data?
              <select id={sheetSelectId} value={sheetIndex} onChange={(event) => onSheet(Number(event.target.value))}>
                {loaded.sheets.map((s, index) => (
                  <option key={s.name} value={index}>
                    {s.name} ({plural(s.rows.length, 'row', 'rows')})
                  </option>
                ))}
              </select>
            </label>
          )}

          {tabs && (
            <p className="small tabs-read" data-testid="tabs-read">
              {tabs.read}
              {tabs.leftOut.length > 0 && <span className="muted"> Left out: {tabs.leftOut.join(' ')}</span>}
            </p>
          )}

          {empty && (
            <div className="notice notice-bad" role="alert">
              <Icon name="alert" />
              <span>
                {loaded!.sheets.length > 1
                  ? 'This sheet has a header row at most, and no data rows. Pick another sheet.'
                  : 'This file has no data rows. Check the export and try again.'}
              </span>
            </div>
          )}

          {peek && !empty && (
            <details className="peek">
              <summary>Show the first {Math.min(PREVIEW_ROWS, peek.rows.length)} rows as read</summary>
              <Preview sheet={peek} />
            </details>
          )}
        </section>
      )}

      {error && (
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </div>
      )}

      {!saved && sheet && mapped && !empty && family.length > 1 && (
        <div className={missing.length === 0 ? 'notice notice-good' : 'notice notice-bad'} role="status" data-testid="recognised">
          <Icon name={missing.length === 0 ? 'check' : 'alert'} />
          <div className="grow">
            {missing.length === 0 ? (
              <strong>
                This looks like {template.family?.reads ?? `a file for ${template.name}`}. The report will be built as{' '}
                {template.name}.
              </strong>
            ) : (
              <strong>
                This file does not look like any of the {family.length} kinds this report reads. It is being read as{' '}
                {template.name}.
              </strong>
            )}
            <p className="muted small">
              {missing.length === 0
                ? viewsOf(template).length === 1
                  ? `This kind of file cannot be split by month, quarter or year. It is reported as "${viewLabel(template, view)}".`
                  : 'The kind of file was worked out from its column names.'
                : 'Match its columns below, or choose the kind of file it is.'}
            </p>
            <label className="field" htmlFor={formatSelectId}>
              Read this file as
              <select
                id={formatSelectId}
                value={template.id}
                onChange={(event) => {
                  const next = family.find((member) => member.id === event.target.value);
                  if (next) onTemplate(next);
                }}
              >
                {family.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                    {member.family?.reads ? `: ${member.family.reads}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {!saved && sheet && mapped && !empty && (
        <>
          <ColumnMatching template={template} table={sheet} mapping={mapping} mapped={mapped} onChange={setMapping} />
          <KeepChoice existing={existing} target={effective} onChange={setTarget} replaceWarning={replaceWarning} />
        </>
      )}

      <div className="foot">
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        {saved ? (
          <button type="button" className="btn btn-primary" onClick={() => onBuild(saved.meta.id)}>
            Build the report
            <Icon name="arrow" />
          </button>
        ) : (
          <div className="row">
            {sheet && !empty && missing.length > 0 && (
              <span className="muted small">Match every required column to continue.</span>
            )}
            {sheet && !empty && missing.length === 0 && unusable.length > 0 && (
              <span className="muted small">
                Nothing in the column matched to {unusable[0].label} could be read. Choose another column to continue.
              </span>
            )}
            {sheet && !empty && missing.length === 0 && unusable.length === 0 && nameTaken && (
              <span className="muted small">You already have data with that name. Add to it, or choose another name.</span>
            )}
            {sheet && !empty && missing.length === 0 && unusable.length === 0 && nameMissing && (
              <span className="muted small">Give this data a name to continue.</span>
            )}
            <button type="button" className="btn btn-primary" disabled={!canSave} onClick={() => void save()}>
              {busy && loaded ? 'Saving…' : effective.kind === 'existing' ? 'Add to saved data' : 'Save and continue'}
              {canSave && <Icon name="arrow" />}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
