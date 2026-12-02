import { useId, useRef, useState, type DragEvent } from 'react';
import { loadFile, type Cell, type LoadedFile, type ParsedSheet } from '../data/parse';
import { VIEW_LABELS, type Template, type ViewKey } from '../templates/schema';
import { Icon } from './Icon';

const PREVIEW_ROWS = 8;
const whole = new Intl.NumberFormat('en-US');

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

function showCell(cell: Cell): string {
  if (cell === null) return '';
  if (cell instanceof Date) return dateTime.format(cell);
  if (typeof cell === 'string') return cell.replace(/\s+/g, ' ');
  return String(cell);
}

function plural(count: number, one: string, many: string): string {
  return `${whole.format(count)} ${count === 1 ? one : many}`;
}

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
  loaded: LoadedFile | undefined;
  sheetIndex: number;
  onLoaded: (file: LoadedFile) => void;
  onSheet: (index: number) => void;
  onBack: () => void;
}

/** Step 2: add a file and see what was read. Column matching joins this screen in the next milestone. */
export function UploadScreen({ template, view, loaded, sheetIndex, onLoaded, onSheet, onBack }: UploadScreenProps) {
  const input = useRef<HTMLInputElement>(null);
  const sheetSelectId = useId();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string>();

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

  const sheet = loaded?.sheets[sheetIndex];
  const empty = sheet !== undefined && sheet.rows.length === 0;

  return (
    <main className="wrap">
      <div className="head">
        <span className="tag tag-accent">
          {template.name} · {VIEW_LABELS[view]}
        </span>
        <h1>Add your data</h1>
        <p className="lead">Your file is read here in the browser. It is not uploaded anywhere.</p>
      </div>

      <section className="card" aria-labelledby="file-heading">
        <h2 id="file-heading">Your file</h2>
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
            <span className="muted small">A help desk export, a budget sheet, an attendance list. One file at a time.</span>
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
                {plural(sheet.rows.length, 'row', 'rows')} · {plural(sheet.columns.length, 'column', 'columns')} · read
                in {readTime(loaded.elapsedMs)}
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

        {error && (
          <div className="notice notice-bad" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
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
      </section>

      {sheet && !empty && (
        <section className="card" aria-labelledby="preview-heading">
          <div className="row spread">
            <h2 id="preview-heading">What was read</h2>
            <span className="muted small">
              First {Math.min(PREVIEW_ROWS, sheet.rows.length)} of {plural(sheet.rows.length, 'row', 'rows')}
            </span>
          </div>
          <Preview sheet={sheet} />
          <p className="muted small">
            This report needs {template.fields.filter((f) => f.required).length} of these columns:{' '}
            {template.fields
              .filter((f) => f.required)
              .map((f) => f.label)
              .join(', ')}
            . You will match them in the next step.
          </p>
        </section>
      )}

      <div className="foot">
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <div className="row">
          <span className="muted small">Column matching is the next part to be built.</span>
          <button type="button" className="btn btn-primary" disabled>
            Match the columns
          </button>
        </div>
      </div>
    </main>
  );
}
