import type { Engine } from './evaluate';
import { isBlank } from './filter';

export interface Unmatched {
  /** The column the values were written in, such as "Grade": the first field the rules read. */
  label: string;
  /** The setting that holds its rules. */
  setting: string;
  /** What that list of rules is called under Targets and rules, such as "Divisions". */
  rules: string;
  /** Rows, across all the data, with something written that no rule matched. */
  rows: number;
  /** What those rows have written, each once, most common first. */
  values: string[];
}

/**
 * For each set of rules that asks to be watched (`flagUnmatched`): the rows that fell through
 * to the fallback although something was written. A row with nothing written is not counted:
 * an empty grade is not a grade the rules failed to recognise.
 */
export function unmatchedValues(engine: Engine): Unmatched[] {
  const found: Unmatched[] = [];
  for (const d of engine.template.derived) {
    if (d.kind !== 'keywordClass' || !d.flagUnmatched) continue;
    const fallback = d.fallbackSetting ? String(engine.settings[d.fallbackSetting] ?? d.fallback) : d.fallback;
    const tally = new Map<string, { written: string; rows: number }>();
    let rows = 0;
    for (const row of engine.rows) {
      if (row[d.key] !== fallback) continue;
      const written = d.sources.map((source) => row[source]).find((value) => !isBlank(value));
      if (written === undefined) continue;
      rows += 1;
      const text = String(written).trim();
      const seen = tally.get(text.toLowerCase());
      if (seen) seen.rows += 1;
      else tally.set(text.toLowerCase(), { written: text, rows: 1 });
    }
    if (rows > 0) {
      const values = [...tally.values()].sort((a, b) => b.rows - a.rows || a.written.localeCompare(b.written)).map((entry) => entry.written);
      const source = d.sources[0];
      const label =
        engine.template.fields.find((f) => f.key === source)?.label ?? engine.template.derived.find((other) => other.key === source)?.label ?? d.label;
      const rules = engine.template.settings.find((setting) => setting.key === d.rulesSetting)?.label ?? d.label;
      found.push({ label, setting: d.rulesSetting, rules, rows, values });
    }
  }
  return found;
}
