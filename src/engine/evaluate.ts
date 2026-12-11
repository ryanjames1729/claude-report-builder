import type { RowSet } from '../data/merge';
import type { Amount, Filter, Metric, Template, ViewKey } from '../templates/schema';
import { mean, median, percentile, sum } from './aggregate';
import { findClusters, type Cluster } from './clusters';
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
  /** Look only at these rows. Used when a breakdown sits inside another breakdown. */
  within?: Row[];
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
  /** Whether `asOf` comes from dates in the file. False when it is only the day the file was loaded. */
  datedByFile: boolean;
  yearStart: number;
  /** The earliest and latest dates in the view's date field, or null with no data. */
  span: { earliest: number; latest: number } | null;
  /** Where the report's figures begin and end: the data's own reach, trimmed to whole months if the template asks. */
  reach: { start: number; end: number } | null;
  /** True when the data has this field. An optional column nobody matched is not there. */
  hasField(key: string): boolean;
  /** False when a metric names a field it cannot do without and the data lacks it. */
  hasMetric(metricKey: string): boolean;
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
  /**
   * Whether a metric's figure for one period can fairly be set against its figure for another.
   * A total (a count, a sum) of part of a period against a whole one cannot: a year so far
   * will always look "down" on the year before. Rates, averages and per-month figures can.
   */
  comparable(metricKey: string, period: Period, other: Period): boolean;
  value(metricKey: string, period: Period, where?: Filter): MetricResult;
  series(metricKey: string, periods: Period[], where?: Filter): MetricResult[];
  /** The metric for each value of a field, largest first. */
  breakdown(metricKey: string, period: Period, byField: string, options?: BreakdownOptions): Group[];
  /** The clusters a `clusters` metric counts in a period, earliest first. Each is given whole, even where it runs past the period. */
  clusters(metricKey: string, period: Period): Cluster[];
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
  // A view with no date field of its own is dated by the day the file was loaded.
  const viewDate = view.dateField ?? '(loaded)';
  const asOfFields = template.asOfFields.length ? template.asOfFields : view.dateField ? [view.dateField] : [];
  // A date with no time of day stands for the whole day, so data dated 31 March runs to the end of 31 March.
  const wholeDays = asOfFields.every((key) => template.fields.find((field) => field.key === key)?.type === 'date');
  const asOfWhere = template.asOfWhere;
  const ends = dataEnd(data, asOfFields, asOfWhere ? (row) => matches(asOfWhere, row, settings) : undefined);
  const undated = !data.fieldKeys.includes(viewDate) && !template.derived.some((d) => d.key === viewDate);
  // A file with one row per month, each dated the first, runs to the end of its last month.
  const latest = ends.latest;
  const dataAsOf =
    latest === null ? null : wholeDays && ends.monthly ? nextMonthStart(latest) - 1 : wholeDays ? latest + 86_400_000 - 1 : latest;
  const asOf = givenAsOf ?? dataAsOf ?? (undated ? (loadedAt ?? 0) : 0);
  const rows = deriveRows(template, data, settings, asOf);
  if (undated) for (const row of rows) row[viewDate] = asOf;
  /**
   * In a view that counts the whole file, a metric can still place rows by a date field of its
   * own, to chart when they were added. Such a metric is not held to the one day every row is
   * counted on.
   */
  const ownDates = (m: Metric): string | undefined => (undated && m.dateField && m.dateField !== viewDate ? m.dateField : undefined);
  const ownSpans = new Map<string, { earliest: number; latest: number } | null>();
  function ownSpan(field: string) {
    if (!ownSpans.has(field)) {
      let found: { earliest: number; latest: number } | null = null;
      for (const row of rows) {
        const at = row[field];
        if (typeof at !== 'number') continue;
        found = found ? { earliest: Math.min(found.earliest, at), latest: Math.max(found.latest, at) } : { earliest: at, latest: at };
      }
      ownSpans.set(field, found);
    }
    return ownSpans.get(field) ?? null;
  }
  const metrics = new Map(template.metrics.map((m) => [m.key, m]));
  const grain = VIEW_GRAIN[viewKey];

  let span: Engine['span'] = null;
  for (const row of rows) {
    const at = row[viewDate];
    if (typeof at !== 'number') continue;
    span = span ? { earliest: Math.min(span.earliest, at), latest: Math.max(span.latest, at) } : { earliest: at, latest: at };
  }

  // Where figures begin and end. With whole months only, a part-month at the start is left out
  // (unless it is all there is), and quarterly and annual views stop at the last finished month.
  let reach: Engine['reach'] = null;
  if (span) {
    let start = template.startsAtFirstDate ? Math.floor(span.earliest / 86_400_000) * 86_400_000 : monthStart(span.earliest);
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

  /**
   * Whole enough to set a total beside another period's: the data begins no later than the
   * period does and runs into its last day. An export pulled on the afternoon of the 31st is the
   * whole month; one pulled on the 20th is not.
   */
  function whole(period: Period): boolean {
    const covered = coverage(period);
    return covered !== null && covered.start === period.start && covered.end > period.end - 86_400_000;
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
  function scope(m: Metric, period: Period, where: Filter | undefined, source: Row[] = rows): Row[] {
    const filter = allOf(m.where, where);
    if (m.kind === 'pointInTime') {
      // "Open at month end" for a month still in progress means open as far as the figures go.
      const moment = m.at === 'asOf' ? asOf + 1 : Math.min(period.end, reach?.end ?? asOf + 1);
      return source.filter((row) => {
        const started = row[m.startField];
        const ended = row[m.endField];
        if (typeof started !== 'number' || started >= moment) return false;
        if (typeof ended === 'number' && ended < moment) return false;
        return !filter || matches(filter, row, settings);
      });
    }
    const dateField = m.dateField ?? viewDate;
    const free = m.wholePeriod || ownDates(m) !== undefined;
    const from = free ? period.start : Math.max(period.start, reach?.start ?? period.start);
    const to = free ? period.end : Math.min(period.end, reach?.end ?? period.end);
    return source.filter((row) => {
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

  /** True for a metric that grows with the length of the period: a count or a sum, or a difference of them. */
  function addsUp(key: string, seen = new Set<string>()): boolean {
    if (seen.has(key)) return false;
    seen.add(key);
    const m = metric(key);
    // A planned amount covers the whole period whatever the data has reached.
    if (m.wholePeriod) return false;
    if (m.kind === 'count' || m.kind === 'sum' || m.kind === 'distinct' || m.kind === 'clusters') return true;
    if (m.kind === 'difference') return addsUp(m.of, seen) || addsUp(m.minus, seen);
    return false;
  }

  /**
   * Answers already worked out. The rows and settings of an engine never change, so a figure
   * asked for again (every redraw of the page asks for all of them) is read back, not recounted.
   * Answers about a caller's own subset of rows are not kept.
   */
  const answers = new Map<string, MetricResult>();
  const breakdowns = new Map<string, Group[]>();

  function value(key: string, period: Period, where?: Filter, within?: Row[]): MetricResult {
    if (within) return measure(key, period, where, within);
    const id = `${key}|${period.start}|${period.end}|${where ? JSON.stringify(where) : ''}`;
    let answer = answers.get(id);
    if (!answer) {
      answer = measure(key, period, where);
      answers.set(id, answer);
    }
    return answer;
  }

  /**
   * The clusters of a `clusters` metric across all the data, not one period's: a run that
   * begins on the last days of a month and ends in the next is one cluster, and can only be
   * seen whole. Kept, because every period asks for the same list.
   */
  const clusterLists = new Map<string, Cluster[]>();
  function allClusters(m: Extract<Metric, { kind: 'clusters' }>, where?: Filter, within?: Row[]): Cluster[] {
    const id = `${m.key}|${where ? JSON.stringify(where) : ''}`;
    const kept = within ? undefined : clusterLists.get(id);
    if (kept) return kept;
    const filter = allOf(m.where, where);
    const amount = (given: number | { setting: string }) => (typeof given === 'number' ? given : Number(settings[given.setting]));
    const found = findClusters(filter ? (within ?? rows).filter((row) => matches(filter, row, settings)) : (within ?? rows), {
      by: m.by,
      dateField: m.dateField ?? viewDate,
      size: amount(m.size),
      days: amount(m.days),
    });
    if (!within) clusterLists.set(id, found);
    return found;
  }

  /** The clusters with a row dated in the period, as far as the figures reach. */
  function clustersIn(m: Extract<Metric, { kind: 'clusters' }>, period: Period, where?: Filter, within?: Row[]): Cluster[] {
    const dateField = m.dateField ?? viewDate;
    const from = Math.max(period.start, reach?.start ?? period.start);
    const to = Math.min(period.end, reach?.end ?? period.end);
    return allClusters(m, where, within).filter((cluster) =>
      cluster.rows.some((row) => {
        const at = row[dateField];
        return typeof at === 'number' && at >= from && at < to;
      }),
    );
  }

  function measure(key: string, period: Period, where?: Filter, within?: Row[]): MetricResult {
    const m = metric(key);
    // A column the file did not bring is not a column of blanks: what depends on it has no value.
    if (m.needs?.some((field) => !known.has(field))) return { value: null, rows: 0 };
    if (m.kind === 'clusters') {
      if (m.by.some((field) => !known.has(field))) return { value: null, rows: 0 };
      const found = clustersIn(m, period, where, within);
      return { value: found.length, rows: found.reduce((n, cluster) => n + cluster.rows.length, 0) };
    }
    if (m.kind === 'ratio') {
      const top = value(m.numerator, period, allOf(m.where, where), within);
      const bottom = value(m.denominator, period, allOf(m.where, where), within);
      const ok = top.value !== null && bottom.value !== null && bottom.value !== 0;
      return { value: ok ? top.value! / bottom.value! : null, rows: bottom.rows };
    }

    if (m.kind === 'difference') {
      const left = value(m.of, period, allOf(m.where, where), within);
      const right = value(m.minus, period, allOf(m.where, where), within);
      const answer = left.value !== null && right.value !== null ? left.value - right.value : null;
      return { value: answer !== null && m.negativeIsBlank && answer < 0 ? null : answer, rows: left.rows };
    }

    if (m.kind === 'setting') {
      const typed = settings[m.setting];
      const usable = typeof typed === 'number' && Number.isFinite(typed) && !(m.zeroIsBlank && typed === 0);
      return { value: usable ? typed : null, rows: 0 };
    }

    if (m.kind === 'elapsed') {
      const passed = Math.min(period.end, asOf + 1) - period.start;
      return { value: reach ? Math.max(0, passed) / (period.end - period.start) : null, rows: 0 };
    }

    if (m.kind === 'entered') {
      // The groups the rows in scope belong to, whenever those rows are from: a division with no
      // absence this week still has its students.
      const filter = allOf(m.where, where);
      const names = new Set<string>();
      for (const row of within ?? rows) {
        if (filter && !matches(filter, row, settings)) continue;
        const found = row[m.by];
        if (!isBlank(found)) for (const name of groupNames(found)) names.add(name.trim().toLowerCase());
      }
      const amounts = (settings[m.setting] as Amount[] | undefined) ?? [];
      let total = 0;
      for (const name of names) {
        const amount = amounts.find((entry) => entry.label.trim().toLowerCase() === name)?.value ?? 0;
        // One group without a number makes the total wrong, so there is no total.
        if (!(amount > 0)) return { value: null, rows: 0 };
        total += amount;
      }
      if (names.size === 0) return { value: null, rows: 0 };
      if (m.times === undefined) return { value: total, rows: names.size };
      const other = value(m.times, period, where, within);
      return { value: other.value === null ? null : total * other.value, rows: other.rows };
    }

    if (m.kind === 'perMonth') {
      const total = value(m.metric, period, allOf(m.where, where), within);
      const months = coverage(period)?.months ?? 0;
      return { value: total.value !== null && months > 0 ? total.value / months : null, rows: total.rows };
    }

    if (m.kind === 'groupsMeeting') {
      if (m.atLeast) {
        const size = value(m.atLeast.metric, period, undefined).value;
        if (size === null || size < m.atLeast.value) return { value: null, rows: 0 };
      }
      // A threshold from a setting is typed as a percentage ("10") when what it tests is a percent.
      const fromSetting = typeof m.value === 'number' ? null : (settings[m.value.setting] as number);
      const threshold =
        fromSetting === null ? (m.value as number) : metric(m.metric).format === 'percent' ? fromSetting / 100 : fromSetting;
      const groups = breakdown(m.metric, period, m.by, { where: allOf(m.where, where), within }).filter(
        (group) => group.name !== BLANK_GROUP,
      );
      const passes = (v: number) =>
        m.op === 'lt' ? v < threshold : m.op === 'lte' ? v <= threshold : m.op === 'gt' ? v > threshold : v >= threshold;
      const hits = groups.filter((group) => group.result.value !== null && passes(group.result.value)).length;
      return { value: hits, rows: groups.length, hits };
    }

    // A count that is the same for every group looks at all the rows, however the caller has narrowed them.
    const everyGroup = m.kind === 'distinct' && m.acrossGroups;
    const inScope = everyGroup ? scope(m, period, undefined) : scope(m, period, where, within);
    switch (m.kind) {
      case 'distinct': {
        const seen = new Set<string>();
        for (const row of inScope) {
          const found = row[m.field];
          if (!isBlank(found)) for (const name of groupNames(found)) seen.add(name);
        }
        return { value: seen.size, rows: inScope.length };
      }
      case 'count':
        return { value: m.zeroIsBlank && inScope.length === 0 ? null : inScope.length, rows: inScope.length };
      case 'pointInTime':
        return { value: inScope.length, rows: inScope.length };
      case 'share': {
        const hits = inScope.filter((row) => matches(m.of, row, settings)).length;
        return { value: inScope.length ? hits / inScope.length : null, rows: inScope.length, hits };
      }
      case 'sum': {
        const total = sum(numbers(inScope, m.field));
        return { value: total === null && m.blankAsZero && inScope.length > 0 ? 0 : total, rows: inScope.length };
      }
      case 'mean':
        return { value: mean(numbers(inScope, m.field)), rows: inScope.length };
      case 'median':
        return { value: median(numbers(inScope, m.field)), rows: inScope.length };
      case 'percentile':
        return { value: percentile(numbers(inScope, m.field), m.p), rows: inScope.length };
    }
  }

  /**
   * Rows sorted into the values of a field, read once per field. A breakdown then measures each
   * group from its own rows, not by searching every row again for every group.
   */
  const partitions = new Map<string, Map<string, Row[]>>();
  function partition(byField: string, source?: Row[]): Map<string, Row[]> {
    const cached = source ? undefined : partitions.get(byField);
    if (cached) return cached;
    const groups = new Map<string, Row[]>();
    for (const row of source ?? rows) {
      for (const name of groupNames(row[byField])) {
        const list = groups.get(name);
        if (list) list.push(row);
        else groups.set(name, [row]);
      }
    }
    if (!source) partitions.set(byField, groups);
    return groups;
  }

  function breakdown(key: string, period: Period, byField: string, options: BreakdownOptions = {}): Group[] {
    if (options.within) return groupsOf(key, period, byField, options);
    const id = `${key}|${period.start}|${period.end}|${byField}|${JSON.stringify([options.where ?? null, options.groups ?? null])}`;
    let groups = breakdowns.get(id);
    if (!groups) {
      groups = groupsOf(key, period, byField, options);
      breakdowns.set(id, groups);
    }
    // A copy, so a caller that sorts or trims its list does not change the one kept here.
    return [...groups];
  }

  function groupsOf(key: string, period: Period, byField: string, options: BreakdownOptions): Group[] {
    const m = metric(key);
    const byGroup = partition(byField, options.within);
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
      for (const row of scope(base, period, allOf(m.kind === 'ratio' ? m.where : undefined, options.where), options.within)) {
        for (const name of groupNames(row[byField])) found.add(name);
      }
      names = [...found];
    }
    const groups = names.map((name) => ({ name, result: value(key, period, options.where, byGroup.get(name) ?? []) }));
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
    datedByFile: dataAsOf !== null,
    yearStart,
    span,
    reach,
    hasField: (key) => known.has(key),
    hasMetric: (key) => !(metric(key).needs ?? []).some((field) => !known.has(field)),
    coverage,
    period: (at = reach ? reach.end - 1 : asOf) => periodOf(grain, at, yearStart),
    covers: (period, metricKey) => {
      const own = metricKey !== undefined ? ownDates(metric(metricKey)) : undefined;
      if (own !== undefined) {
        const dates = ownSpan(own);
        return dates !== null && period.end > dates.earliest && period.start <= dates.latest;
      }
      if (coverage(period) !== null) return true;
      const planned = metricKey !== undefined && wholePeriod(metric(metricKey));
      return planned && span !== null && period.end > monthStart(span.earliest) && period.start <= span.latest;
    },
    isPartial: (period) => coverage(period)?.complete !== true,
    comparable: (key, period, other) => !addsUp(key) || (whole(period) && whole(other)),
    value: (key, period, where) => value(key, period, where),
    series: (key, periods, where) => periods.map((period) => value(key, period, where)),
    breakdown,
    clusters: (key, period) => {
      const m = metric(key);
      if (m.kind !== 'clusters') throw new Error(`"${key}" is not a count of clusters in ${template.name}.`);
      return m.by.some((field) => !known.has(field)) || m.needs?.some((field) => !known.has(field)) ? [] : clustersIn(m, period);
    },
  };
}
