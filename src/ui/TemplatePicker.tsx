import { viewsAcross, type Choice } from '../templates/family';
import type { TemplateRegistry } from '../templates/registry';
import { viewLabel, type Template, type ViewKey } from '../templates/schema';
import type { ReportState } from '../data/reportState';
import { day } from './format';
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

/** A report the user has opened before, and whether its data is still here. */
export interface Recent {
  state: ReportState;
  template: Template;
  hasData: boolean;
}

interface TemplatePickerProps {
  registry: TemplateRegistry;
  /** The cards: one per report type, or one for a family of report types that read different exports. */
  choices: Choice[];
  recents: Recent[];
  onResume: (recent: Recent) => void;
  template: Template | undefined;
  view: ViewKey | undefined;
  onTemplate: (template: Template) => void;
  onView: (view: ViewKey) => void;
  onContinue: () => void;
}

/** Step 1: what to report on, then how much time it covers. */
export function TemplatePicker({ registry, choices, recents, onResume, template, view, onTemplate, onView, onContinue }: TemplatePickerProps) {
  const chosen = template && choices.find((choice) => choice.members.some((m) => m.id === template.id));
  // A family offers every period any of its members has; the file decides which member it is.
  const views = chosen ? viewsAcross(chosen.members) : [];
  const from = (v: ViewKey) => chosen!.members.find((m) => m.views[v])!;
  const ready = chosen !== undefined && view !== undefined && views.includes(view);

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
        {choices.map((choice) => {
          const selected = choice === chosen;
          const lead = choice.members[0];
          const tag = choice.members.length > 1 ? `Reads ${choice.members.length} kinds of file` : lead.source;
          return (
            <button
              key={choice.key}
              type="button"
              className="choice"
              aria-pressed={selected}
              // Picking the family again keeps whichever member the last file turned it into.
              onClick={() => onTemplate(selected && template ? template : lead)}
            >
              <Thumb kind={lead.thumb} />
              <h3>{choice.name}</h3>
              <span className="muted small">{choice.description}</span>
              {selected ? <span className="tag tag-accent">Selected</span> : tag && <span className="tag">{tag}</span>}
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

      {chosen && (
        <section className="head" aria-labelledby="period-heading">
          <h2 id="period-heading">How much time should it cover?</h2>
          <div className="options">
            {views.map((v) => (
              <button key={v} type="button" className="option" aria-pressed={v === view} onClick={() => onView(v)}>
                <span className="radio" aria-hidden="true" />
                <span>
                  <strong>{viewLabel(from(v), v)}</strong>
                  <br />
                  <span className="muted small">{from(v).views[v]!.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {recents.length > 0 && (
        <section className="card" aria-labelledby="recent-heading">
          <h2 id="recent-heading">Pick up where you left off</h2>
          <div>
            {recents.map((recent) => (
              <div className="item" key={recent.state.id} data-testid="recent">
                <div className="grow">
                  <h3>
                    {recent.template.name}
                    {recent.state.last ? ` · ${viewLabel(recent.template, recent.state.last.view)}` : ''}
                  </h3>
                  <span className="muted small">
                    {recent.state.last ? `${recent.state.last.periodLabel} · ` : ''}
                    {recent.state.datasetName} · last opened {day(recent.state.updatedAt)}
                    {!recent.hasData && ' · its data is no longer stored'}
                  </span>
                </div>
                <button type="button" className="btn" onClick={() => onResume(recent)}>
                  {recent.hasData ? 'Open' : 'Add its file again'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="foot">
        <span className="muted small">Step 1 of 4</span>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={onContinue}>
          {ready ? `Continue with ${chosen.name}, ${viewLabel(from(view), view).toLowerCase()}` : 'Pick a report to continue'}
          {ready && <Icon name="arrow" />}
        </button>
      </div>
    </main>
  );
}
