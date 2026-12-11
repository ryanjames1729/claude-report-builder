import { useRef, useState } from 'react';
import { BackupError } from '../data/backup';
import { RETENTION_DAYS, expiresAt } from '../data/retention';
import type { DatasetMeta, Retention } from '../data/store';
import type { Datasets } from '../data/useDatasets';
import type { Template } from '../templates/schema';
import { day, plural, size } from './format';
import { Icon } from './Icon';

function retentionValue(retention: Retention): string {
  return retention.kind === 'days' ? `days:${retention.days}` : retention.kind;
}

function parseRetention(value: string): Retention {
  if (value === 'keep' || value === 'session') return { kind: value };
  return { kind: 'days', days: Number(value.slice(5)) };
}

interface DatasetRowProps {
  meta: DatasetMeta;
  templateName: string;
  data: Datasets;
}

function DatasetRow({ meta, templateName, data }: DatasetRowProps) {
  const [confirming, setConfirming] = useState(false);
  const expires = expiresAt(meta);
  const lastFile = meta.merges[0];
  const dayChoices = [...new Set<number>([...RETENTION_DAYS, ...(meta.retention.kind === 'days' ? [meta.retention.days] : [])])].sort((a, b) => a - b);

  return (
    <section className="card" aria-label={meta.name} data-testid="dataset">
      <div className="row spread">
        <div className="grow">
          <h2>{meta.name}</h2>
          <span className="muted small">
            {templateName} · {plural(meta.rowCount, 'row', 'rows')} · {size(meta.bytes)} · last used {day(meta.lastUsedAt)}
          </span>
        </div>
        {!confirming ? (
          <button type="button" className="btn" onClick={() => setConfirming(true)}>
            Delete
          </button>
        ) : (
          <div className="row" role="group" aria-label={`Delete ${meta.name}?`}>
            <span className="small">Delete {meta.name}? This cannot be undone.</span>
            <button type="button" className="btn btn-danger" onClick={() => void data.remove(meta.id)}>
              Delete it
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        )}
      </div>
      <label className="field">
        How long to keep it
        <select
          value={retentionValue(meta.retention)}
          onChange={(event) => void data.setRetention(meta, parseRetention(event.target.value))}
        >
          <option value="keep">Keep on this computer until I delete it</option>
          {dayChoices.map((days) => (
            <option key={days} value={`days:${days}`}>
              Delete after {days} days without use
            </option>
          ))}
          <option value="session">This session only (remove it from this computer's storage now)</option>
        </select>
      </label>
      <p className="muted small">
        {meta.retention.kind === 'session'
          ? 'Held in memory only. It is gone when this tab closes or reloads.'
          : expires !== null
            ? `Stored in this browser. If it is not used again, it is removed when the app is next opened after ${day(expires)}.`
            : 'Stored in this browser on this computer until you delete it.'}
        {lastFile && ` Last file added: ${lastFile.fileName}, ${day(lastFile.at)}.`}
      </p>
    </section>
  );
}

interface YourDataPanelProps {
  data: Datasets;
  templates: Template[];
  /** How many reports have saved wording, questions, settings or colour choices. */
  reportCount: number;
  onDeleteReports: () => void;
  onDone: () => void;
}

/** Everything the app holds, with the controls to remove it, back it up and bring it back. */
export function YourDataPanel({ data, templates, reportCount, onDeleteReports, onDone }: YourDataPanelProps) {
  const input = useRef<HTMLInputElement>(null);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [message, setMessage] = useState<{ bad: boolean; text: string }>();
  const nameOf = (id: string) => templates.find((t) => t.id === id)?.name ?? 'Unknown report type';

  async function restore(file: File | undefined) {
    if (!file) return;
    try {
      const restored = await data.restore(file);
      setMessage({ bad: false, text: `${plural(restored, 'dataset was', 'datasets were')} restored from ${file.name}.` });
    } catch (e) {
      setMessage({
        bad: true,
        text: e instanceof BackupError ? e.message : `${file.name} could not be restored.`,
      });
    } finally {
      if (input.current) input.current.value = '';
    }
  }

  return (
    <main className="wrap">
      <div className="head">
        <h1>Your data</h1>
        <p className="lead">
          Everything this app holds is listed here. It is stored in this browser, on this computer, and nowhere else.
        </p>
      </div>

      {data.removedOnOpen.length > 0 && (
        <div className="notice" role="status">
          <Icon name="alert" />
          <span>
            {data.removedOnOpen.map((m) => m.name).join(', ')}{' '}
            {data.removedOnOpen.length === 1 ? 'was' : 'were'} removed when the app opened, after going unused past the
            limit you set.
          </span>
        </div>
      )}

      {message && (
        <div className={message.bad ? 'notice notice-bad' : 'notice'} role={message.bad ? 'alert' : 'status'}>
          <Icon name={message.bad ? 'alert' : 'check'} />
          <span>{message.text}</span>
        </div>
      )}

      {data.ready && data.datasets.length === 0 && (
        <section className="card" data-testid="nothing-stored">
          <h2>No data is stored</h2>
          <p className="muted">This app is holding no rows from any file in this browser.</p>
        </section>
      )}

      {data.datasets.map((meta) => (
        <DatasetRow key={meta.id} meta={meta} templateName={nameOf(meta.templateId)} data={data} />
      ))}

      {reportCount > 0 && (
        <section className="card" aria-labelledby="edits-heading" data-testid="report-edits">
          <div className="row spread">
            <div className="grow">
              <h2 id="edits-heading">Report edits</h2>
              <span className="muted small">
                Wording, questions, settings and colour choices for {plural(reportCount, 'report', 'reports')}. They hold what you typed,
                and no rows from your data. They stay when a dataset is deleted, so the report comes back when its file does.
              </span>
            </div>
            <button type="button" className="btn" onClick={onDeleteReports}>
              Delete report edits
            </button>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="backup-heading">
        <h2 id="backup-heading">Back up and restore</h2>
        <p className="muted small">
          A backup is one file holding everything listed above. Treat it like the original exports: anyone who has the
          file can read the data in it.
        </p>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          aria-label="Choose a backup file to restore"
          onChange={(event) => void restore(event.target.files?.[0])}
        />
        <div className="row">
          <button
            type="button"
            className="btn"
            disabled={data.datasets.length === 0 && reportCount === 0}
            onClick={() => void data.downloadBackup()}
          >
            <Icon name="download" />
            Download a backup
          </button>
          <button type="button" className="btn" onClick={() => input.current?.click()}>
            <Icon name="upload" />
            Restore from a backup
          </button>
        </div>
      </section>

      <div className="foot">
        <button type="button" className="btn btn-primary" onClick={onDone}>
          Back to the report
        </button>
        {(data.datasets.length > 0 || reportCount > 0) &&
          (!confirmingAll ? (
            <button type="button" className="btn" onClick={() => setConfirmingAll(true)}>
              Delete everything
            </button>
          ) : (
            <div className="row" role="group" aria-label="Delete everything?">
              <span className="small">Delete all data and report edits? This cannot be undone.</span>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmingAll(false);
                  void data.removeAll().then(onDeleteReports);
                }}
              >
                Delete everything
              </button>
              <button type="button" className="btn" onClick={() => setConfirmingAll(false)}>
                Cancel
              </button>
            </div>
          ))}
      </div>
    </main>
  );
}
