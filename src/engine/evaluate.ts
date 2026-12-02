import type { RowSet } from '../data/merge';
import type { Filter, Metric, Template, ViewKey } from '../templates/schema';
import { mean, median, percentile, sum } from './aggregate';
import { deriveRows, latestMoment } from './derive';
import { allOf, isBlank, matches, type Row, type Settings } from './filter';
import { DEFAULT_YEAR_START, periodOf, VIEW_GRAIN, type Grain, type Period } from './periods';

export interface MetricResult {
  /** The number, or null when there is nothing to measure (no rows, or nothing to divide by). Shares are 0 to 1. */
  value: number | null;
  /** Rows the metric looked at. For a share this is the denominator. */
  rows: number;
  /** For a share: rows that met the condition. "102 of 137". */
  hits?: number;
}

export interface Group {
  name: string;
  result: MetricResult;
}

export interface BreakdownOptions {
  /** A further condition on top of the metric's own. */
  where?: Filter;
  /** Use exactly these groups, in this order, instead of the ones found in the period. */
  groups?: string[];
}

export interface Engine {
  template: Template;
  viewKey: ViewKey;
  /** Size of this view's periods. */
  grain: Grain;
  /** Rows with derived fields added. */
  rows: Row[];
  settings: Settings;
  /** The moment the data runs through. */
  asOf: number;
  yearStart: number;
  /** The earliest and latest dates in the view's date field, or null with no data. */
  span: { earliest: number; latest: number } | null;
  /** The view's period containing a moment (by default, the end of the data). */
  period(at?: number): Period;
  /** False for a period the data does not reach: before its first date, or after its last. Such a period has no figures, not zeros. */
  covers(period: Period): boolean;
  /** True when the data stops before the period does, so its totals are not final. */
  isPartial(period: Period): boolean;
  value(metricKey: string, period: Period, where?: Filter): MetricResult;
  series(metricKey: string, periods: Period[], where?: Filter): MetricResult[];
  /** The metric for each value of a field, largest first. */
  breakdown(metricKey: string, period: Period, byField: string, options?: BreakdownOptions): Group[];
}

export interface EngineInput {
  template: Template;
  viewKey: ViewKey;
  data: RowSet;
  /** Values that replace the template's setting defaults. */
  settings?: Settings;
  /** Overrides how far the data runs. Normally worked out from the data itself. */
  asOf?: number;
}

export const BLANK_GROUP = '(blank)';

function groupNames(value: Row[string]): string[] {
  if (isBlank(value)) return [BLANK_GROUP];
  return Array.isArray(value) ? value : [String(value)];
}

export function createEngine({ template, viewKey, data, settings: overrides, asOf: givenAsOf }: EngineInput): Engine {
  const view = template.views[viewKey];
  if (!view) throw new Error(`${template.name} has no ${viewKey} view.`);

  const settings: Settings = {};
  for (const setting of template.settings) settings[setting.key] = setting.default;
  Object.assign(settings, overrides);

  const yearStart = typeof settings.yearStartMonth === 'number' ? settings.yearStartMonth : DEFAULT_YEAR_START;
  const asOfFields = template.asOfFields.length ? template.asOfFields : [view.dateField];
  const asOf = givenAsOf ?? latestMoment(data, asOfFields) ?? 0;
  const rows = deriveRows(template, data, settings, asOf);
  const metrics = new Map(template.metrics.map((m) => [m.key, m]));
  const grain = VIEW_GRAIN[viewKey];

  let span: Engine['span'] = null;
  for (const row of rows) {
    const at = row[view.dateField];
    if (typeof at !== 'number') continue;
    span = span ? { earliest: Math.min(span.earliest, at), latest: Math.max(span.latest, at) } : { earliest: at, latest: at };
  }

  function metric(key: string): Metric {
    const found = metrics.get(key);
    if (!found) throw new Error(`"${key}" is not a metric in ${template.name}.`);
    return found;
  }

  /** The rows a metric measures in a period. */
  function scope(m: Metric, period: Period, where: Filter | undefined): Row[] {
    const filter = allOf(m.where, where);
    if (m.kind === 'pointInTime') {
      // "Open at month end" for a month still in progress means open as far as the data goes.
      const moment = m.at === 'asOf' ? asOf + 1 : Math.min(period.end, asOf + 1);
      return rows.filter((row) => {
        const started = row[m.startField];
        const ended = row[m.endField];
        if (typeof started !== 'number' || started >= moment) return false;
        if (typeof ended === 'number' && ended < moment) return false;
        return !filter || matches(filter, row, settings);
      });
    }
    const dateField = m.dateField ?? view!.dateField;
    return rows.filter((row) => {
      const at = row[dateField];
      if (typeof at !== 'number' || at < period.start || at >= period.end) return false;
      return !filter || matches(filter, row, settings);
    });
  }

  function numbers(inScope: Row[], field: string): number[] {
    const values: number[] = [];
    for (const row of inScope) {
      const value = row[field];
      if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
    }
    return values;
  }

  function value(key: string, period: Period, where?: Filter): MetricResult {
    const m = metric(key);
    if (m.kind === 'ratio') {
      const top = value(m.numerator, period, allOf(m.where, where));
      const bottom = value(m.denominator, period, allOf(m.where, where));
      const ok = top.value !== null && bottom.value !== null && bottom.value !== 0;
      return { value: ok ? top.value! / bottom.value! : null, rows: bottom.rows };
    }

    if (m.kind === 'groupsMeeting') {
      const threshold = typeof m.value === 'number' ? m.value : (settings[m.value.setting] as number);
      const groups = breakdown(m.metric, period, m.by, { where: allOf(m.where, where) }).filter(
        (group) => group.name !== BLANK_GROUP,
      );
      const passes = (v: number) =>
        m.op === 'lt' ? v < threshold : m.op === 'lte' ? v <= threshold : m.op === 'gt' ? v > threshold : v >= threshold;
      const hits = groups.filter((group) => group.result.value !== null && passes(group.result.value)).length;
      return { value: hits, rows: groups.length, hits };
    }

    const inScope = scope(m, period, where);
    switch (m.kind) {
      case 'count':
      case 'pointInTime':
        return { value: inScope.length, rows: inScope.length };
      case 'share': {
        const hits = inScope.filter((row) => matches(m.of, row, settings)).length;
        return { value: inScope.length ? hits / inScope.length : null, rows: inScope.length, hits };
      }
      case 'sum':
        return { value: sum(numbers(inScope, m.field)), rows: inScope.length };
      case 'mean':
        return { value: mean(numbers(inScope, m.field)), rows: inScope.length };
      case 'median':
        return { value: median(numbers(inScope, m.field)), rows: inScope.length };
      case 'percentile':
        return { value: percentile(numbers(inScope, m.field), m.p), rows: inScope.length };
    }
  }

  function breakdown(key: string, period: Period, byField: string, options: BreakdownOptions = {}): Group[] {
    const m = metric(key);
    let names = options.groups;
    if (!names) {
      // Groups come from the rows this metric would count. A ratio takes them from its denominator.
      const base = m.kind === 'ratio' ? metric(m.denominator) : m.kind === 'groupsMeeting' ? metric(m.metric) : m;
      const found = new Set<string>();
      for (const row of scope(base, period, allOf(m.kind === 'ratio' ? m.where : undefined, options.where))) {
        for (const name of groupNames(row[byField])) found.add(name);
      }
      names = [...found];
    }
    const groups = names.map((name) => ({
      name,
      result: value(
        key,
        period,
        allOf(options.where, name === BLANK_GROUP ? { field: byField, op: 'isEmpty' } : { field: byField, op: 'eq', value: name }),
      ),
    }));
    if (!options.groups) {
      groups.sort((a, b) => (b.result.value ?? -Infinity) - (a.result.value ?? -Infinity) || a.name.localeCompare(b.name));
    }
    return groups;
  }

  return {
    template,
    viewKey,
    grain,
    rows,
    settings,
    asOf,
    yearStart,
    span,
    period: (at = asOf) => periodOf(grain, at, yearStart),
    covers: (period) => span !== null && period.end > span.earliest && period.start <= asOf,
    isPartial: (period) => asOf < period.end,
    value,
    series: (key, periods, where) => periods.map((period) => value(key, period, where)),
    breakdown,
  };
}
