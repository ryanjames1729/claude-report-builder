import type { TemplateRegistry } from '../templates/registry';
import { VIEW_LABELS, viewsOf, type Template, type ViewKey } from '../templates/schema';
import { Icon } from './Icon';

function Thumb({ kind }: { kind: Template['thumb'] }) {
  if (kind === 'rows') {
    return (
      <span className="thumb thumb-rows" aria-hidden="true">
        <i style={{ width: '100%' }} />
        <i style={{ width: '71%' }} />
        <i style={{ width: '55%' }} />
        <i className="alt" style={{ width: '30%' }} />
      </span>
    );
  }
  return (
    <span className="thumb" aria-hidden="true">
      <i style={{ height: '40%' }} />
      <i className="alt" style={{ height: '34%' }} />
      <i style={{ height: '62%' }} />
      <i className="alt" style={{ height: '70%' }} />
      <i style={{ height: '100%' }} />
      <i className="alt" style={{ height: '86%' }} />
    </span>
  );
}

interface TemplatePickerProps {
  registry: TemplateRegistry;
  template: Template | undefined;
  view: ViewKey | undefined;
  onTemplate: (template: Template) => void;
  onView: (view: ViewKey) => void;
  onContinue: () => void;
}

/** Step 1: what to report on, then how much time it covers. */
export function TemplatePicker({ registry, template, view, onTemplate, onView, onContinue }: TemplatePickerProps) {
  const ready = template !== undefined && view !== undefined;

  return (
    <main className="wrap">
      <div className="head">
        <h1>What would you like to report on?</h1>
        <p className="lead">
          Pick the kind of report, then how much time it should cover. You will add your file in the next step.
        </p>
      </div>

      {registry.templates.length === 0 && (
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" />
          <div>
            <strong>No report types are available.</strong>
            <p className="muted small">The app was built without any usable template files.</p>
          </div>
        </div>
      )}

      <div className="grid">
        {registry.templates.map((t) => {
          const selected = t.id === template?.id;
          return (
            <button
              key={t.id}
              type="button"
              className="choice"
              aria-pressed={selected}
              onClick={() => onTemplate(t)}
            >
              <Thumb kind={t.thumb} />
              <h3>{t.name}</h3>
              <span className="muted small">{t.description}</span>
              {selected ? (
                <span className="tag tag-accent">Selected</span>
              ) : (
                t.source && <span className="tag">{t.source}</span>
              )}
            </button>
          );
        })}
      </div>

      {registry.rejected.length > 0 && (
        <div className="notice notice-bad" role="status">
          <Icon name="alert" />
          <div>
            <strong>
              {registry.rejected.length === 1
                ? 'One template file could not be loaded.'
                : `${registry.rejected.length} template files could not be loaded.`}
            </strong>
            {registry.rejected.map((r) => (
              <div key={r.file}>
                <p className="small">{r.file}</p>
                <ul>
                  {r.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {template && (
        <section className="head" aria-labelledby="period-heading">
          <h2 id="period-heading">How much time should it cover?</h2>
          <div className="options">
            {viewsOf(template).map((v) => (
              <button key={v} type="button" className="option" aria-pressed={v === view} onClick={() => onView(v)}>
                <span className="radio" aria-hidden="true" />
                <span>
                  <strong>{VIEW_LABELS[v]}</strong>
                  <br />
                  <span className="muted small">{template.views[v]!.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="foot">
        <span className="muted small">Step 1 of 4</span>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={onContinue}>
          {ready ? `Continue with ${template.name}, ${VIEW_LABELS[view].toLowerCase()}` : 'Pick a report to continue'}
          {ready && <Icon name="arrow" />}
        </button>
      </div>
    </main>
  );
}
