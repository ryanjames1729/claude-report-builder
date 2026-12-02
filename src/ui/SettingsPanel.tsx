import { useEffect, useId, useRef, useState } from 'react';
import type { Engine } from '../engine/evaluate';
import { checkSettingValue, type KeywordRule, type Setting, type Template } from '../templates/schema';
import { count, plural } from './format';
import { Icon } from './Icon';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const splitList = (text: string) =>
  text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/** A text box that keeps what is typed until the user leaves it, then hands over the parsed list. */
function ListInput({ label, value, onCommit, hideLabel = false }: { label: string; value: string[]; onCommit: (list: string[]) => void; hideLabel?: boolean }) {
  const [draft, setDraft] = useState(value.join(', '));
  const joined = value.join(', ');
  useEffect(() => setDraft(joined), [joined]);
  return (
    <input
      type="text"
      aria-label={hideLabel ? label : undefined}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => onCommit(splitList(draft))}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

interface RulesEditorProps {
  setting: Setting;
  rules: KeywordRule[];
  template: Template;
  engine: Engine;
  onChange: (rules: KeywordRule[]) => void;
}

/** Keyword rules, first match wins. Shows how many rows each rule catches, and some it misses. */
function RulesEditor({ setting, rules, template, engine, onChange }: RulesEditorProps) {
  const derived = template.derived.find((d) => d.kind === 'keywordClass' && d.rulesSetting === setting.key);
  const field = derived?.key;
  const fallback = derived?.kind === 'keywordClass' ? derived.fallback : 'Other';
  const source = derived?.kind === 'keywordClass' ? derived.sources[0] : undefined;

  const counts = new Map<string, number>();
  const unmatched: string[] = [];
  if (field) {
    for (const row of engine.rows) {
      const label = String(row[field] ?? '');
      counts.set(label, (counts.get(label) ?? 0) + 1);
      if (label === fallback && source && unmatched.length < 8) {
        const text = row[source];
        if (typeof text === 'string' && text && !unmatched.includes(text)) unmatched.push(text);
      }
    }
  }

  const replace = (index: number, rule: KeywordRule) => onChange(rules.map((r, i) => (i === index ? rule : r)));
  const move = (index: number, by: number) => {
    const next = [...rules];
    const [rule] = next.splice(index, 1);
    next.splice(index + by, 0, rule);
    onChange(next);
  };

  return (
    <div className="rules">
      <div className="row spread">
        <span className="muted small">Tried top to bottom. A row gets the first topic with a keyword found in it.</span>
        <button type="button" className="btn btn-small" onClick={() => onChange([{ label: 'New topic', keywords: [] }, ...rules])}>
          Add a topic at the top
        </button>
      </div>
      <div className="rules-list">
        {rules.map((rule, index) => (
          <div className="rule" key={index} data-testid="rule">
            <div className="rule-order">
              <button type="button" aria-label={`Move ${rule.label} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                ↑
              </button>
              <button type="button" aria-label={`Move ${rule.label} down`} disabled={index === rules.length - 1} onClick={() => move(index, 1)}>
                ↓
              </button>
            </div>
            <input
              type="text"
              className="rule-label"
              aria-label={`Topic ${index + 1} name`}
              value={rule.label}
              onChange={(event) => replace(index, { ...rule, label: event.target.value })}
            />
            <ListInput label={`Keywords for ${rule.label}`} hideLabel value={rule.keywords} onCommit={(keywords) => replace(index, { ...rule, keywords })} />
            <span className="rule-count" title="Rows in all the data that get this topic">
              {count(counts.get(rule.label) ?? 0)}
            </span>
            <button type="button" className="rule-remove" aria-label={`Remove ${rule.label}`} onClick={() => onChange(rules.filter((_, i) => i !== index))}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <p className="small">
        <strong>{fallback}:</strong> {plural(counts.get(fallback) ?? 0, 'row matches', 'rows match')} no rule.
      </p>
      {unmatched.length > 0 && (
        <details className="peek">
          <summary>Show some that match no rule</summary>
          <ul className="unmatched">
            {unmatched.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

interface SettingsPanelProps {
  template: Template;
  engine: Engine;
  /** Settings the user has changed from the template's defaults. */
  overrides: Record<string, unknown>;
  onChange: (setting: Setting, value: unknown) => void;
  onClose: () => void;
}

/** The report type's settings: targets, rules and the like. Every change recomputes the report behind it. */
export function SettingsPanel({ template, engine, overrides, onChange, onClose }: SettingsPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const changed = template.settings.filter((setting) => setting.key in overrides);

  return (
    <dialog ref={dialog} className="settings" aria-labelledby={headingId} onClose={onClose}>
      <div className="settings-head">
        <div>
          <h2 id={headingId}>Targets and rules</h2>
          <span className="muted small">
            These apply to every period of this report. They are saved on this computer with the report.
          </span>
        </div>
        <button type="button" className="btn" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </div>

      <div className="settings-body">
        {template.settings.map((setting) => {
          const value = engine.settings[setting.key];
          const isChanged = setting.key in overrides;
          const set = (next: unknown) => {
            if (checkSettingValue(setting, next) === null) onChange(setting, next);
          };
          return (
            <section className="setting" key={setting.key} data-setting={setting.key}>
              <div className="row spread">
                <h3>
                  {setting.label}
                  {isChanged && <span className="tag tag-accent setting-changed">Changed</span>}
                </h3>
                {isChanged && (
                  <button type="button" className="link-button" onClick={() => onChange(setting, setting.default)}>
                    Reset to default
                  </button>
                )}
              </div>
              {setting.help && <p className="muted small">{setting.help}</p>}

              {setting.type === 'number' && (
                <label className="setting-inline">
                  <input
                    type="number"
                    aria-label={setting.label}
                    value={typeof value === 'number' ? value : ''}
                    min={0}
                    step="any"
                    onChange={(event) => event.target.value !== '' && set(Number(event.target.value))}
                  />
                  {setting.unit && <span className="muted">{setting.unit}</span>}
                </label>
              )}
              {setting.type === 'month' && (
                <select aria-label={setting.label} value={Number(value)} onChange={(event) => set(Number(event.target.value))}>
                  {MONTHS.map((name, i) => (
                    <option key={name} value={i + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
              {setting.type === 'text' && <input type="text" aria-label={setting.label} value={String(value ?? '')} onChange={(event) => set(event.target.value)} />}
              {setting.type === 'boolean' && (
                <label className="setting-inline">
                  <input type="checkbox" checked={value === true} onChange={(event) => set(event.target.checked)} />
                  <span>Yes</span>
                </label>
              )}
              {setting.type === 'choice' && (
                <select aria-label={setting.label} value={String(value)} onChange={(event) => set(event.target.value)}>
                  {(setting.options ?? []).map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              )}
              {setting.type === 'list' && (
                <>
                  <ListInput label={setting.label} hideLabel value={(value as string[]) ?? []} onCommit={set} />
                  <span className="muted small">Separate entries with commas.</span>
                </>
              )}
              {setting.type === 'keywordRules' && (
                <RulesEditor setting={setting} rules={(value as KeywordRule[]) ?? []} template={template} engine={engine} onChange={set} />
              )}
            </section>
          );
        })}
      </div>

      {changed.length > 0 && (
        <div className="settings-foot">
          <Icon name="alert" small />
          <span className="small">
            {plural(changed.length, 'setting differs', 'settings differ')} from this report type's defaults.
          </span>
          <button type="button" className="link-button" onClick={() => changed.forEach((setting) => onChange(setting, setting.default))}>
            Reset all
          </button>
        </div>
      )}
    </dialog>
  );
}
