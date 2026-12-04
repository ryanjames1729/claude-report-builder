import { useId } from 'react';
import type { MergeSummary } from '../data/merge';
import { describeRetention } from '../data/retention';
import type { DatasetMeta, Retention } from '../data/store';
import { count, day, plural } from './format';
import { Icon } from './Icon';

/** Where a file's rows will go: into a saved dataset, or a new one. */
export type Target = { kind: 'existing'; datasetId: string } | { kind: 'new'; name: string; retention: Retention };

const RETENTION_CHOICES: { retention: Retention; title: string; detail: string }[] = [
  {
    retention: { kind: 'keep' },
    title: 'Keep on this computer',
    detail: 'Saved in this browser, so the next export adds to it. Delete it any time from Your data.',
  },
  {
    retention: { kind: 'session' },
    title: 'This session only',
    detail: 'Nothing is saved. It is gone when you close or reload the tab.',
  },
  {
    retention: { kind: 'days', days: 90 },
    title: 'Delete after 90 days without use',
    detail: 'Saved in this browser, then removed the next time the app opens after that.',
  },
];

interface KeepChoiceProps {
  /** Saved datasets of this report type that the file could be added to. */
  existing: DatasetMeta[];
  target: Target;
  onChange: (target: Target) => void;
  /** Set when the file cannot be matched to saved rows and would replace them. */
  replaceWarning?: string;
}

export function KeepChoice({ existing, target, onChange, replaceWarning }: KeepChoiceProps) {
  const nameId = useId();
  const asNew: Target =
    target.kind === 'new' ? target : { kind: 'new', name: '', retention: { kind: 'keep' } };

  return (
    <section className="card" aria-labelledby="keep-heading">
      <h2 id="keep-heading">{existing.length ? 'Where should this go?' : 'How long should this stay?'}</h2>

      {existing.length > 0 && (
        <div className="options">
          {existing.map((meta) => (
            <button
              key={meta.id}
              type="button"
              className="option"
              aria-pressed={target.kind === 'existing' && target.datasetId === meta.id}
              onClick={() => onChange({ kind: 'existing', datasetId: meta.id })}
            >
              <span className="radio" aria-hidden="true" />
              <span>
                <strong>Add to {meta.name}</strong>
                <br />
                <span className="muted small">
                  {plural(meta.rowCount, 'row', 'rows')} saved · {describeRetention(meta.retention).toLowerCase()}
                </span>
              </span>
            </button>
          ))}
          <button
            type="button"
            className="option"
            aria-pressed={target.kind === 'new'}
            onClick={() => onChange(asNew)}
          >
            <span className="radio" aria-hidden="true" />
            <span>
              <strong>Start a new dataset</strong>
              <br />
              <span className="muted small">Kept apart from what is already saved.</span>
            </span>
          </button>
        </div>
      )}

      {target.kind === 'existing' && replaceWarning && (
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" />
          <span>{replaceWarning}</span>
        </div>
      )}

      {target.kind === 'new' && (
        <>
          <label className="field" htmlFor={nameId}>
            Name for this data
            <input
              id={nameId}
              type="text"
              value={target.name}
              maxLength={60}
              onChange={(event) => onChange({ ...target, name: event.target.value })}
            />
          </label>
          <div className="options">
            {RETENTION_CHOICES.map((choice) => (
              <button
                key={choice.title}
                type="button"
                className="option"
                aria-pressed={target.retention.kind === choice.retention.kind}
                onClick={() => onChange({ ...target, retention: choice.retention })}
              >
                <span className="radio" aria-hidden="true" />
                <span>
                  <strong>{choice.title}</strong>
                  <br />
                  <span className="muted small">{choice.detail}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="stat">
      <b>{count(value)}</b>
      <span>{label}</span>
    </div>
  );
}

interface SavedSummaryProps {
  meta: DatasetMeta;
  summary: MergeSummary;
  fileName: string;
  onAddAnother: () => void;
}

/** What happened when the file was saved. */
export function SavedSummary({ meta, summary, fileName, onAddAnother }: SavedSummaryProps) {
  const sentence =
    summary.mode === 'new'
      ? `${fileName} is now ${meta.name}.`
      : summary.mode === 'merged'
        ? `${fileName} was added to ${meta.name}, matched row by row.`
        : `${fileName} replaced the rows in ${meta.name}, because there was no column to match rows on.`;

  return (
    <section className="card" aria-labelledby="saved-heading" data-testid="saved-summary">
      <div className="row spread">
        <h2 id="saved-heading">
          {meta.retention.kind === 'session' ? 'Ready for this session' : 'Saved on this computer'}
        </h2>
        <span className="status status-good">
          <Icon name="check" small />
          {describeRetention(meta.retention)}
        </span>
      </div>
      <p>{sentence}</p>
      <div className="stats">
        <Stat value={summary.added} label="New" />
        <Stat value={summary.updated} label="Updated" />
        <Stat value={summary.unchanged} label="Unchanged" />
        <Stat value={summary.after} label="Total now" />
      </div>
      {(summary.skipped > 0 || summary.repeated > 0) && (
        <p className="muted small">
          {summary.skipped > 0 && `${plural(summary.skipped, 'row was', 'rows were')} left out for having no ID. `}
          {summary.repeated > 0 &&
            `${plural(summary.repeated, 'row repeated', 'rows repeated')} an ID from earlier in the file; the last one was kept.`}
        </p>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={onAddAnother}>
          Add another file
        </button>
        <span className="muted small">Saved {day(meta.lastUsedAt)}.</span>
      </div>
    </section>
  );
}

/** Saved data of this report type, shown before a file is added. */
export function SavedData({ datasets, onUse }: { datasets: DatasetMeta[]; onUse: (id: string) => void }) {
  if (datasets.length === 0) return null;
  return (
    <section className="card" aria-labelledby="saved-data-heading">
      <h2 id="saved-data-heading">Already saved</h2>
      <div>
        {datasets.map((meta) => (
          <div className="item" key={meta.id}>
            <div className="grow">
              <h3>{meta.name}</h3>
              <span className="muted small">
                {plural(meta.rowCount, 'row', 'rows')} · last used {day(meta.lastUsedAt)} ·{' '}
                {describeRetention(meta.retention).toLowerCase()}
              </span>
            </div>
            <button type="button" className="btn" onClick={() => onUse(meta.id)}>
              Build the report from this
            </button>
          </div>
        ))}
      </div>
      <p className="muted small">Or add a newer export below and it will be merged in first.</p>
    </section>
  );
}
