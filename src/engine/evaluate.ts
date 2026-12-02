import type { RowSet } from '../data/merge';
import type { Filter, Metric, Template, ViewKey } from '../templates/schema';
import { mean, median, percentile, sum } from './aggregate';
import { dataEnd, deriveRows } from './derive';
import { allOf, isBlank, matches, type Row, type Settings } from './filter';
import { DEFAULT_YEAR_START, monthRange, monthsBetween, monthStart, nextMonthStart, periodOf, VIEW_GRAIN, type Grain, type Period } from './periods';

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

/** The part of a period the data actually reaches. */
export interface Coverage {
  start: number;
  /** First instant after the covered part. */
  end: number;
  /** Whole months covered, at least 1 when anything is. */
  months: number;
  /** "October and November". */
  label: string;
  /** "Oct–Nov". */
  shortLabel: string;
  /** True when the whole period is covered. */
  complete: boolean;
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
  /** True when the file has no date column for this view. Every row then counts toward the period that holds the day the file was loaded. */
  undated: boolean;
  yearStart: number;
  /** The earliest and latest dates in the view's date field, or null with no data. */
  span: { earliest: number; latest: number } | null;
  /** Where the report's figures begin and end: the data's own reach, trimmed to whole months if the template asks. */
  reach: { start: number; end: number } | null;
  /** True when the data has this field. An optional column nobody matched is not there. */
  hasField(key: string): boolean;
  /** The part of a period the figures cover. Null when they cover none of it. */
  coverage(period: Period): Coverage | null;
  /** The view's period containing a moment (by default, the end of the data). */
  period(at?: number): Period;
  /**
   * False for a period the data does not reach: before its first date, or after its last. Such a
   * period has no figures, not zeros. Give a metric to ask about that metric: one that counts
   * the whole period (a budget) also reaches the months to come that the file holds rows for.
   */
  covers(period: Period, metricKey?: string): boolean;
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
  /** When the file was loaded, as clock time. Only used for a file with no dates, which has nothing else to say when it is from. */
  loadedAt?: number;
}

export const BLANK_GROUP = '(blank)';

function groupNames(value: Row[string]): string[] {
  if (isBlank(value)) return [BLANK_GROUP];
  return Array.isArray(value) ? value : [String(value)];
}

export function createEngine({ template, viewKey, data, settings: overrides, asOf: givenAsOf, loadedAt }: EngineInput): Engine {
  const view = template.views[viewKey];
  if (!view) throw new Error(`${template.name} has no ${viewKey} view.`);

  const settings: Settings = {};
  for (const setting of template.settings) settings[setting.key] = setting.default;
  Object.assign(settings, overrides);

  const yearStart = typeof settings.yearStartMonth === 'number' ? settings.yearStartMonth : DEFAULT_YEAR_START;
  const asOfFields = template.asOfFields.length ? template.asOfFields : [view.dateField];
  // A date with no time of day stands for the whole day, so data dated 31 March runs to the end of 31 March.
  const wholeDays = asOfFields.every((key) => template.fields.find((field) => field.key === key)?.type === 'date');
  const asOfWhere = template.asOfWhere;
  const ends = dataEnd(data, asOfFields, asOfWhere ? (row) => matches(asOfWhere, row, settings) : undefined);
  const undated = !data.fieldKeys.includes(view.dateField) && !template.derived.some((d) => d.key === view.dateField);
  // A file with one row per month, each dated the first, runs to the end of its last month.
  const latest = ends.latest;
  const dataAsOf =
    latest === null ? null : wholeDays && ends.monthly ? nextMonthStart(latest) - 1 : wholeDays ? latest + 86_400_000 - 1 : latest;
  const asOf = givenAsOf ?? dataAsOf ?? (undated ? (loadedAt ?? 0) : 0);
  const rows = deriveRows(template, data, settings, asOf);
  if (undated) for (const row of rows) row[view.dateField] = asOf;
  const metrics = new Map(template.metrics.map((m) => [m.key, m]));
  const grain = VIEW_GRAIN[viewKey];

  let span: Engine['span'] = null;
  for (const row of rows) {
    const at = row[view.dateField];
    if (typeof at !== 'number') continue;
    span = span ? { earliest: Math.min(span.earliest, at), latest: Math.max(span.latest, at) } : { earliest: at, latest: at };
  }

  // Where figures begin and end. With whole months only, a part-month at the start is left out
  // (unless it is all there is), and quarterly and annual views stop at the last finished month.
  let reach: Engine['reach'] = null;
  if (span) {
    let start = monthStart(span.earliest);
    let end = asOf + 1;
    if (template.completeMonths) {
      const startsOnFirst = new Date(span.earliest).getUTCDate() === 1;
      const laterMonth = nextMonthStart(span.earliest);
      if (!startsOnFirst && span.latest >= laterMonth) start = laterMonth;
      if (grain !== 'month' && grain !== 'day' && monthStart(asOf) > start) end = monthStart(asOf);
    }
    reach = { start, end };
  }
  const known = new Set([...data.fieldKeys, ...template.derived.map((d) => d.key)]);

  function coverage(period: Period): Coverage | null {
    if (!reach) return null;
    const start = Math.max(period.start, reach.start);
    const end = Math.min(period.end, reach.end);
    if (end <= start) return null;
    const range = monthRange(start, end);
    return {
      start,
      end,
      months: Math.max(1, monthsBetween(start, end) + (monthStart(end) === end ? 0 : 1)),
      label: range.long,
      shortLabel: range.short,
      complete: start === period.start && end === period.end,
    };
  }

  function metric(key: string): Metric {
    const found = metrics.get(key);
    if (!found) throw new Error(`"${key}" is not a metric in ${template.name}.`);
    return found;
  }

  /** Does this metric, or the ones it is made from, count the whole period? */
  function wholePeriod(m: Metric): boolean {
    if (m.wholePeriod) return true;
    if (m.kind === 'ratio') return wholePeriod(metric(m.numerator)) && wholePeriod(metric(m.denominator));
    if (m.kind === 'difference') return wholePeriod(metric(m.of)) && wholePeriod(metric(m.minus));
    return false;
  }

  /** The rows a metric measures in a period. */
  function scope(m: Metric, period: Period, where: Filter | undefined): Row[] {
    const filter = allOf(m.where, where);
    if (m.kind === 'pointInTime') {
      // "Open at month end" for a month still in progress means open as far as the figures go.
      const moment = m.at === 'asOf' ? asOf + 1 : Math.min(period.end, reach?.end ?? asOf + 1);
      return rows.filter((row) => {
        const started = row[m.startField];
        const ended = row[m.endField];
        if (typeof started !== 'number' || started >= moment) return false;
        if (typeof ended === 'number' && ended < moment) return false;
        return !filter || matches(filter, row, settings);
      });
    }
    const dateField = m.dateField ?? view!.dateField;
    const from = m.wholePeriod ? period.start : Math.max(period.start, reach?.start ?? period.start);
    const to = m.wholePeriod ? period.end : Math.min(period.end, reach?.end ?? period.end);
    return rows.filter((row) => {
      const at = row[dateField];
      if (typeof at !== 'number' || at < from || at >= to) return false;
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

    if (m.kind === 'difference') {
      const left = value(m.of, period, allOf(m.where, where));
      const right = value(m.minus, period, allOf(m.where, where));
      const ok = left.value !== null && right.value !== null;
      return { value: ok ? left.value! - right.value! : null, rows: left.rows };
    }

    if (m.kind === 'elapsed') {
      const passed = Math.min(period.end, asOf + 1) - period.start;
      return { value: reach ? Math.max(0, passed) / (period.end - period.start) : null, rows: 0 };
    }

    if (m.kind === 'perMonth') {
      const total = value(m.metric, period, allOf(m.where, where));
      const months = coverage(period)?.months ?? 0;
      return { value: total.value !== null && months > 0 ? total.value / months : null, rows: total.rows };
    }

    if (m.kind === 'groupsMeeting') {
      // A threshold from a setting is typed as a percentage ("10") when what it tests is a percent.
      const fromSetting = typeof m.value === 'number' ? null : (settings[m.value.setting] as number);
      const threshold =
        fromSetting === null ? (m.value as number) : metric(m.metric).format === 'percent' ? fromSetting / 100 : fromSetting;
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
      const base =
        m.kind === 'ratio'
          ? metric(m.denominator)
          : m.kind === 'difference'
            ? metric(m.of)
            : m.kind === 'groupsMeeting' || m.kind === 'perMonth'
              ? metric(m.metric)
              : m;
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
    undated,
    yearStart,
    span,
    reach,
    hasField: (key) => known.has(key),
    coverage,
    period: (at = reach ? reach.end - 1 : asOf) => periodOf(grain, at, yearStart),
    covers: (period, metricKey) => {
      if (coverage(period) !== null) return true;
      const planned = metricKey !== undefined && wholePeriod(metric(metricKey));
      return planned && span !== null && period.end > monthStart(span.earliest) && period.start <= span.latest;
    },
    isPartial: (period) => coverage(period)?.complete !== true,
    value,
    series: (key, periods, where) => periods.map((period) => value(key, period, where)),
    breakdown,
  };
}
