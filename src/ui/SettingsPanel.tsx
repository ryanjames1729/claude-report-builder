import { useEffect, useId, useRef, useState } from 'react';
import type { Engine } from '../engine/evaluate';
import { checkSettingValue, type Amount, type KeywordRule, type Setting, type Template } from '../templates/schema';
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
        <span className="muted small">
          {derived?.kind === 'keywordClass' && derived.match === 'firstWords'
            ? 'A row gets the topic with a keyword it begins with, as a whole word: “yes” is found in “Yes, on Monday”, not in “Not yet”.'
            : derived?.kind === 'keywordClass' && derived.match === 'wholeWords'
            ? 'Tried top to bottom. A row gets the first topic with a keyword found in it as a whole word: “k” is found in “K-staff”, not in “staff”.'
            : 'Tried top to bottom. A row gets the first topic with a keyword found in it.'}
        </span>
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

interface AmountsEditorProps {
  setting: Setting;
  amounts: Amount[];
  template: Template;
  engine: Engine;
  onChange: (amounts: Amount[]) => void;
}

/** A number for each group, such as the students enrolled in each division. Groups found in the data are listed even before they have a number. */
function AmountsEditor({ setting, amounts, template, engine, onChange }: AmountsEditorProps) {
  const metric = template.metrics.find((m) => m.kind === 'entered' && m.setting === setting.key);
  const field = metric?.kind === 'entered' ? metric.by : undefined;
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const inData: string[] = [];
  if (field) {
    for (const row of engine.rows) {
      const name = row[field];
      if (typeof name === 'string' && name.trim() !== '' && !inData.some((known) => same(known, name))) inData.push(name.trim());
    }
  }
  const listed = [...amounts, ...inData.filter((name) => !amounts.some((entry) => same(entry.label, name))).map((label) => ({ label, value: 0 }))];
  const waiting = inData.filter((name) => !(listed.find((entry) => same(entry.label, name))!.value > 0));

  return (
    <div className="rules">
      <div className="amounts">
        {listed.map((entry, index) => (
          <label className="amount" key={entry.label} data-testid="amount">
            <span>{entry.label}</span>
            <input
              type="number"
              min={0}
              step={1}
              placeholder="Not set"
              aria-label={`${setting.label}: ${entry.label}`}
              value={entry.value > 0 ? entry.value : ''}
              onChange={(event) => {
                const typed = Number(event.target.value);
                const value = event.target.value === '' || !Number.isFinite(typed) || typed < 0 ? 0 : typed;
                onChange(listed.map((other, i) => (i === index ? { ...other, value } : other)));
              }}
            />
            {field && !inData.some((name) => same(name, entry.label)) && <span className="muted small">Not in this data</span>}
          </label>
        ))}
      </div>
      {waiting.length > 0 && (
        <p className="small" data-testid="amounts-waiting">
          <strong>No number yet for:</strong> {waiting.join(', ')}. The report leaves out what depends on these numbers until each has one.
        </p>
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
                <NumberSetting
                  label={setting.label}
                  value={typeof value === 'number' ? value : null}
                  unit={setting.unit}
                  // Where the starting value is 0, "0" means "not given", so an emptied box goes back to it.
                  emptyValue={setting.default === 0 ? 0 : undefined}
                  min={setting.min}
                  whole={setting.whole}
                  onChange={set}
                />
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
              {setting.type === 'amounts' && (
                <AmountsEditor setting={setting} amounts={(value as Amount[]) ?? []} template={template} engine={engine} onChange={set} />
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

interface NumberSettingProps {
  label: string;
  value: number | null;
  unit?: string;
  /** What an emptied box stands for. With none, an emptied box changes nothing until a number is typed. */
  emptyValue?: number;
  /** The least the setting can be: a smaller number typed in becomes this. */
  min?: number;
  /** Whole numbers only: one typed with a decimal is rounded. */
  whole?: boolean;
  onChange(value: number): void;
}

/**
 * A number box that can be cleared and retyped. While the user is typing, the box shows what
 * they typed; the setting only takes a value that is a number.
 */
function NumberSetting({ label, value, unit, emptyValue, min, whole, onChange }: NumberSettingProps) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="setting-inline">
      <input
        type="number"
        aria-label={label}
        value={typed ?? (value === null ? '' : String(value))}
        min={min ?? 0}
        step={whole ? 1 : 'any'}
        onChange={(event) => {
          const text = event.target.value;
          setTyped(text);
          if (text === '') {
            if (emptyValue !== undefined) onChange(emptyValue);
          } else if (Number.isFinite(Number(text))) {
            // The box keeps what was typed until it is left; the setting takes the number the rule can use.
            const number = whole ? Math.round(Number(text)) : Number(text);
            onChange(min !== undefined && number < min ? min : number);
          }
        }}
        onBlur={() => setTyped(null)}
      />
      {unit && <span className="muted">{unit}</span>}
    </label>
  );
}
