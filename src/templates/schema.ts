import { z } from 'zod';
import { phraseKey } from '../engine/words';

/**
 * The template format. A template is one report type: what it needs from a file,
 * what it measures, and how each period view (monthly, quarterly, annual) is laid out.
 * Templates are data only. See PLAN.md, "Template vocabulary".
 */

const key = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]*$/, 'must start with a lowercase letter and use only letters and digits');

export const fieldSchema = z.object({
  key,
  label: z.string().min(1),
  type: z.enum(['text', 'number', 'date', 'datetime', 'list']),
  required: z.boolean().default(false),
  /**
   * Rows from a later file replace rows with the same value in this field. With several such
   * fields, a row is told apart by all of them together: a student and a day, say.
   */
  mergeKey: z.boolean().default(false),
  /** Column names that usually hold this field, used to match columns automatically. */
  aliases: z.array(z.string()).default([]),
  /** Never matched to a column automatically, whatever the column is called: a student's name, which the user must ask for. */
  matchByHand: z.boolean().default(false),
  /**
   * A number field that holds a share from 0 to 1. A file may write it as a percent ("50%") or as
   * whole numbers (50); both are read as 0.5. Anything that is still outside 0 to 1 is left blank.
   */
  share: z.boolean().default(false),
  help: z.string().optional(),
});

export const settingSchema = z.object({
  key,
  label: z.string().min(1),
  /**
   * `amounts` is a number a person types for each of a few named groups, such as the students
   * enrolled in each division. A zero means "not typed in yet".
   */
  type: z.enum(['number', 'text', 'boolean', 'month', 'choice', 'list', 'keywordRules', 'amounts']),
  default: z.unknown(),
  unit: z.string().optional(),
  /** For a number: the least it can be. A smaller number typed in becomes this. */
  min: z.number().optional(),
  /** For a number: whole numbers only. One typed with a decimal is rounded. */
  whole: z.boolean().default(false),
  options: z.array(z.string()).optional(),
  help: z.string().optional(),
});

/** A literal value, or the current value of a setting. */
const valueOrSetting = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.object({ setting: key }),
  /** Another field of the same row: "division is not the grade's usual division". */
  z.object({ field: key }),
]);

const comparison = z.object({
  field: key,
  op: z.enum(['eq', 'ne', 'in', 'notIn', 'lt', 'lte', 'gt', 'gte', 'between', 'isEmpty', 'notEmpty']),
  value: z.union([valueOrSetting, z.array(valueOrSetting)]).optional(),
});

export type Filter =
  | z.infer<typeof comparison>
  | { all: Filter[] }
  | { any: Filter[] }
  | { not: Filter };

export const filterSchema: z.ZodType<Filter> = z.lazy(() =>
  z.union([
    comparison,
    z.object({ all: z.array(filterSchema).min(1) }),
    z.object({ any: z.array(filterSchema).min(1) }),
    z.object({ not: filterSchema }),
  ]),
);

export const derivedSchema = z.discriminatedUnion('kind', [
  /** First rule whose keyword appears in any of the source fields. Rules come from a keywordRules setting. */
  z.object({
    kind: z.literal('keywordClass'),
    key,
    label: z.string().min(1),
    sources: z.array(key).min(1),
    rulesSetting: key,
    fallback: z.string().default('Other'),
    /** A text setting that names the fallback, for when the user should be able to rename it. */
    fallbackSetting: key.optional(),
    /** Leave the result empty, rather than the fallback, when every source is empty. */
    emptyWhenBlank: z.boolean().default(false),
    /**
     * How a keyword is looked for. `anywhere` finds it inside a longer word ("print" in
     * "printer"), which keeps rules for sentences short. `wholeWords` counts it only as a word
     * of its own, or as words in a row for a keyword of several: right for a short code such as
     * a grade, where "k" must not be found in "staff". `firstWords` counts it only where the
     * text begins with it: a yes-or-no column, where "Yes - not all families" is a yes.
     */
    match: z.enum(['anywhere', 'wholeWords', 'firstWords']).default('anywhere'),
    /**
     * Say on the Review step how many rows have something written that no rule matched. For a
     * field where that means a value the rules have not met yet, not a catch-all that is
     * expected to be large.
     */
    flagUnmatched: z.boolean().default(false),
  }),
  /** Time between two date fields. Empty when either is missing. */
  z.object({
    kind: z.literal('duration'),
    key,
    label: z.string().min(1),
    from: key,
    to: key,
    unit: z.enum(['minutes', 'hours', 'days']),
  }),
  /** A number sorted into named ranges. `edges` are the upper bounds of every range but the last. */
  z.object({
    kind: z.literal('bucket'),
    key,
    label: z.string().min(1),
    source: key,
    edges: z.array(z.number()).min(1),
    labels: z.array(z.string()).min(2),
  }),
  /** Renames or groups values. */
  z.object({
    kind: z.literal('valueMap'),
    key,
    label: z.string().min(1),
    source: key,
    map: z.record(z.string(), z.string()),
    fallback: z.string().optional(),
  }),
  /** The source value when the condition holds, otherwise empty. For example, a closed date only when the status says closed. */
  z.object({
    kind: z.literal('valueWhen'),
    key,
    label: z.string().min(1),
    source: key,
    where: filterSchema,
  }),
  /** A number multiplied or divided by a constant, such as minutes into hours. */
  z.object({
    kind: z.literal('scale'),
    key,
    label: z.string().min(1),
    source: key,
    multiplyBy: z.number().default(1),
    divideBy: z.number().refine((n) => n !== 0, 'cannot be zero').default(1),
  }),
  /** Two number fields combined, such as actual minus budget. Dividing by zero gives empty. */
  z.object({
    kind: z.literal('combine'),
    key,
    label: z.string().min(1),
    left: key,
    op: z.enum(['add', 'subtract', 'multiply', 'divide']),
    right: key,
    /** Read an empty side as zero, for exports that leave a count blank (or write a dash) when it is none. */
    blankAsZero: z.boolean().default(false),
  }),
  /** Time from a date field to the moment the data runs through. `whole` counts calendar days. */
  z.object({
    kind: z.literal('age'),
    key,
    label: z.string().min(1),
    from: key,
    unit: z.enum(['hours', 'days']),
    whole: z.boolean().default(true),
  }),
  /**
   * One cell that holds several values, split into each of them: "Financial; Relocation" counts
   * once under each. Empty parts are dropped, and a row with none is empty.
   */
  z.object({ kind: z.literal('split'), key, label: z.string().min(1), source: key, separators: z.array(z.string().min(1)).min(1).default([';']) }),
  /**
   * What most rows with the same `by` value have in `source`: a grade's usual division, worked
   * out from the file. A row keeps its own value where its group has no single most common
   * one, or where `by` is empty. Rows with nothing in `source` do not count towards it.
   */
  z.object({ kind: z.literal('usualFor'), key, label: z.string().min(1), source: key, by: key }),
  /** Text fields joined into one label, skipping empty ones: "Technology · Supplies". */
  z.object({ kind: z.literal('join'), key, label: z.string().min(1), sources: z.array(key).min(2), separator: z.string().default(' · ') }),
  /** The day of the week a date falls on: "Monday". */
  z.object({ kind: z.literal('weekday'), key, label: z.string().min(1), source: key }),
  /** Labels an email address by whether its domain matches a setting. */
  z.object({
    kind: z.literal('emailDomainClass'),
    key,
    label: z.string().min(1),
    source: key,
    domainSetting: key,
    match: z.string(),
    other: z.string(),
  }),
]);

const metricBase = {
  key,
  label: z.string().min(1),
  /** The date field that places a row in a period. Defaults to the view's own date field. */
  dateField: key.optional(),
  where: filterSchema.optional(),
  /**
   * Optional fields this metric cannot be worked out without. When the file did not bring one,
   * the metric has no value, so it is left out of sentences and tables. Without this, a count
   * of rows where a missing column "is empty" would count every row.
   */
  needs: z.array(key).optional(),
  /**
   * Count the whole period, even the part after the data ends. For planned amounts such as a
   * budget, where the rows for later months are already in the file.
   */
  wholePeriod: z.boolean().default(false),
  format: z.enum(['number', 'percent', 'hours', 'days', 'currency']).default('number'),
  decimals: z.number().int().min(0).max(4).default(0),
  /** Write a plain number with no more decimals than it needs, up to `decimals`: 3, 45.2, 10.25. For sums of part-students. */
  trimZeros: z.boolean().default(false),
  /** Which direction is good news, for colouring changes. */
  better: z.enum(['up', 'down', 'neither']).default('neither'),
  /**
   * Other words people use for this figure when they type a question for the report to
   * answer: "absences" and "days missed" for Days absent. The metric's own label always counts.
   * A metric with this list (even an empty one) can be asked about in every view; without it,
   * only where it is a key figure. Plain, public words only: a template is a public file.
   */
  asks: z.array(z.string().min(1)).optional(),
};

export const metricSchema = z.discriminatedUnion('kind', [
  /** Rows counted. With `zeroIsBlank`, a count of none is no value, so a block that needs it is left off. */
  z.object({ kind: z.literal('count'), zeroIsBlank: z.boolean().default(false), ...metricBase }),
  /**
   * A field added up. With `blankAsZero`, rows with nothing in the field add up to zero, not to
   * nothing: for an export that leaves a count empty, or writes a dash, when it is none.
   */
  z.object({ kind: z.literal('sum'), field: key, blankAsZero: z.boolean().default(false), ...metricBase }),
  z.object({ kind: z.literal('mean'), field: key, ...metricBase }),
  z.object({ kind: z.literal('median'), field: key, ...metricBase }),
  z.object({ kind: z.literal('percentile'), field: key, p: z.number().min(0).max(100), ...metricBase }),
  /**
   * How many different values a field has among the rows in scope: students absent, or days with
   * any record. With `acrossGroups`, the count ignores any narrowing to one group, so it is the
   * same for every group: the number of school days is the same whichever student is asked about.
   */
  z.object({ kind: z.literal('distinct'), field: key, acrossGroups: z.boolean().default(false), ...metricBase }),
  /** Rows meeting `of`, as a share of the rows in scope. */
  z.object({ kind: z.literal('share'), of: filterSchema, ...metricBase }),
  /** One metric divided by another. */
  z.object({ kind: z.literal('ratio'), numerator: key, denominator: key, ...metricBase }),
  /**
   * Numbers a person typed in for each group (an `amounts` setting), added up for the groups the
   * rows in scope belong to: the students enrolled in the divisions a file covers. For what a
   * file cannot say, such as how many students were present when it lists absences only. With
   * `times`, multiplied by another metric: enrolled × school days. Empty until every group in
   * scope has a number.
   */
  z.object({ kind: z.literal('entered'), setting: key, by: key, times: key.optional(), ...metricBase }),
  /**
   * One number a person typed in (a `number` setting), such as the students enrolled or next
   * year's target, so other metrics can be worked out from it. With `zeroIsBlank`, a zero means
   * nobody has typed it yet and anything built on it stays empty.
   */
  z.object({ kind: z.literal('setting'), setting: key, zeroIsBlank: z.boolean().default(true), ...metricBase }),
  /**
   * One metric minus another, such as budget minus spent. With `negativeIsBlank`, an answer below
   * zero is no answer: more students leaving than there are to leave means a number was typed wrong.
   */
  z.object({ kind: z.literal('difference'), of: key, minus: key, negativeIsBlank: z.boolean().default(false), ...metricBase }),
  /** How much of the period has passed at the point the data runs through, as a share. */
  z.object({ kind: z.literal('elapsed'), ...metricBase }),
  /** Another metric averaged over the months the period covers, so a part-quarter compares fairly with a whole one. */
  z.object({ kind: z.literal('perMonth'), metric: key, ...metricBase }),
  /**
   * How many groups meet a test: for example, students (the groups) whose absence rate (the
   * metric) is at or above a threshold. `rows` in the result is the number of groups.
   */
  z.object({
    kind: z.literal('groupsMeeting'),
    by: key,
    metric: key,
    op: z.enum(['lt', 'lte', 'gt', 'gte']),
    value: z.union([z.number(), z.object({ setting: key })]),
    /**
     * Give no count at all unless this other metric is at least this large for the period. With
     * three school days in a file, one absence is a third of them and says nothing about a pattern.
     */
    atLeast: z.object({ metric: key, value: z.number() }).optional(),
    ...metricBase,
  }),
  /**
   * How many clusters: runs of rows that share every `by` field (the same illness in the same
   * grade), at least `size` of them, dated within `days` days in a row. Runs that share a row
   * are one cluster. A cluster counts toward every period one of its rows is dated in, so one
   * that runs across a month's end is in both months. Rows with nothing in a `by` field form
   * no cluster; `where` leaves out the groups that should not, such as a catch-all.
   */
  z.object({
    kind: z.literal('clusters'),
    by: z.array(key).min(1).max(3),
    size: z.union([z.number().int().min(2), z.object({ setting: key })]),
    days: z.union([z.number().int().min(1), z.object({ setting: key })]),
    ...metricBase,
  }),
  /**
   * Rows "open" at one moment: started before it and not ended by it. The moment is the end
   * of the period (or the end of the data, if that comes first), or always the end of the data.
   */
  z.object({
    kind: z.literal('pointInTime'),
    startField: key,
    endField: key,
    at: z.enum(['periodEnd', 'asOf']).default('periodEnd'),
    ...metricBase,
  }),
]);

const seriesSchema = z.object({
  metric: key,
  label: z.string().min(1),
  /** Narrows this series, for example to one team. */
  where: filterSchema.optional(),
});

/** Leave a block or figure out when the data lacks any of these fields, such as an optional column nobody matched. */
const needs = z.array(key).optional();
/** Leave a block, figure or column out when this metric has no value for the period: a rate that waits on numbers nobody has typed in yet. */
const needsValue = key.optional();
/** When a block is shown: `needs` and `needsValue` as above, and `showWhen` names a yes-or-no setting that must be on. */
const shown = { needs, needsValue, showWhen: key.optional() };
/** Use exactly these groups, in this order, instead of the largest first: the days of the week, say. */
const fixedGroups = z.array(z.string().min(1)).min(1).optional();

const flagSchema = z.object({ op: z.enum(['lt', 'lte', 'gt', 'gte']), value: z.number(), word: z.string().min(1) });
const width = z.enum(['full', 'half']).default('full');

/** Which periods a chart runs over: the last N of the view's size, or each smaller period inside the current one. */
const rangeSchema = z.union([
  z.object({ trailing: z.number().int().min(2).max(36) }),
  z.object({ each: z.enum(['day', 'week', 'month', 'quarter']) }),
]);

/** Which period a table column or comparison is about. */
const whenSchema = z.enum(['current', 'previous', 'yearEarlier']);

/**
 * One auto-written sentence. Text holds placeholders in braces, such as {opened},
 * {opened@previous}, {period.name} or {trend:opened|up from|down from|level with}.
 * A sentence whose numbers are missing, or whose `when` test fails, is left out.
 */
export const factSchema = z.object({
  text: z.string().min(1),
  /** What to write when `text` cannot be written, such as the same sentence without its comparison. */
  otherwise: z.string().min(1).optional(),
  /** Leave the sentence out when the data lacks any of these fields. */
  needs: z.array(key).optional(),
  /** Write the sentence about one group: the highest or lowest value of a metric across a field. */
  group: z
    .object({
      by: key,
      metric: key,
      pick: z.enum(['highest', 'lowest']),
      exclude: z.array(z.string()).default([]),
      /** Only consider groups where this other metric is at least this large. */
      atLeast: z.object({ metric: key, value: z.number() }).optional(),
    })
    .optional(),
  when: z
    .object({
      metric: key,
      part: z.enum(['value', 'hits', 'rows']).default('value'),
      op: z.enum(['lt', 'lte', 'gt', 'gte']),
      value: z.number(),
    })
    .optional(),
});

export const blockSchema = z.discriminatedUnion('kind', [
  /** Starts a new section of the page. */
  z.object({ kind: z.literal('section'), id: key, title: z.string().min(1), note: z.string().optional(), ...shown }),
  /** The row of large numbers, each with its change against the period before. */
  z.object({
    kind: z.literal('keyFigures'),
    id: key,
    figures: z
      .array(
        z.object({
          metric: key,
          label: z.string().optional(),
          detail: z.string().optional(),
          /** Show the change against the period before. Turn off where a part-period would be set against a whole one. */
          compare: z.boolean().default(true),
          needs,
          needsValue,
        }),
      )
      .min(1)
      .max(6),
    ...shown,
  }),
  /** Vertical bars over time, one group of bars per period. */
  z.object({ kind: z.literal('columns'), id: key, caption: z.string().min(1), series: z.array(seriesSchema).min(1).max(3), range: rangeSchema, width, ...shown }),
  /** Lines over time. */
  z.object({
    kind: z.literal('lines'),
    id: key,
    caption: z.string().min(1),
    series: z.array(seriesSchema).min(1).max(4),
    range: rangeSchema,
    /** For a percent that stays high, such as attendance: start the axis at 50, 80 or 90% rather than zero. */
    zoom: z.boolean().default(false),
    width,
    ...shown,
  }),
  /** Bars for one metric with a line for another, both counted on the same axis. */
  z.object({ kind: z.literal('columnsAndLine'), id: key, caption: z.string().min(1), columns: seriesSchema, line: seriesSchema, range: rangeSchema, width, ...shown }),
  /** Horizontal bars, one per value of a field, with an optional marker for a comparison period. */
  z.object({
    kind: z.literal('bars'),
    id: key,
    caption: z.string().min(1),
    metric: key,
    by: key,
    compare: z.enum(['previous', 'yearEarlier']).optional(),
    groups: fixedGroups,
    limit: z.number().int().min(1).max(30).default(15),
    width,
    ...shown,
  }),
  /** One row per value of a field, one column per metric. */
  z.object({
    kind: z.literal('table'),
    id: key,
    caption: z.string().min(1),
    by: key,
    /** Heading of the first column. */
    rowLabel: z.string().min(1),
    columns: z
      .array(
        z.object({
          metric: key,
          at: whenSchema.default('current'),
          label: z.string().min(1),
          /** Marks a cell in words when its value passes a test, such as a share below a third. */
          flag: flagSchema.optional(),
          needsValue,
        }),
      )
      .min(1)
      .max(8),
    groups: fixedGroups,
    /** Row order: by the first column, largest first, or by name (numbers in order, so grades read K, 1, 2 … 12). */
    order: z.enum(['value', 'name']).default('value'),
    limit: z.number().int().min(1).max(50).default(20),
    width,
    ...shown,
  }),
  /** One row per period, one column per metric: a scorecard. With `by`, one row per period and group. */
  z.object({
    kind: z.literal('periodTable'),
    id: key,
    caption: z.string().min(1),
    range: z.object({ trailing: z.number().int().min(2).max(12) }),
    /** Heading of the first column. */
    rowLabel: z.string().min(1).default('Period'),
    /** Split each period's row by the values of this field. */
    by: key.optional(),
    byLabel: z.string().optional(),
    /** Add a column saying which months each period covers. */
    showMonths: z.boolean().default(false),
    columns: z.array(z.object({ metric: key, label: z.string().min(1), flag: flagSchema.optional() })).min(1).max(8),
    width,
    ...shown,
  }),
  /** One row per value of a field, one shaded column per period, and optional plain columns after them. */
  z.object({
    kind: z.literal('heatTable'),
    id: key,
    caption: z.string().min(1),
    metric: key,
    by: key,
    rowLabel: z.string().min(1),
    range: rangeSchema,
    limit: z.number().int().min(1).max(30).default(15),
    columns: z
      .array(z.object({ metric: key, at: whenSchema.default('current'), label: z.string().min(1), flag: flagSchema.optional() }))
      .max(5)
      .default([]),
    ...shown,
  }),
  /**
   * The clusters a `clusters` metric counts, one to a row: what they share, how many rows, and
   * the first and last date. `also` adds a column counting the rows of each that pass a test.
   */
  z.object({
    kind: z.literal('clusters'),
    id: key,
    caption: z.string().min(1),
    metric: key,
    /** Heading of the count column, such as "Entries". */
    countLabel: z.string().min(1).default('Rows'),
    /** `needs` leaves the column out when the file lacks a field the test reads. */
    also: z.object({ label: z.string().min(1), where: filterSchema, needs }).optional(),
    /** What to say when there are none. */
    empty: z.string().min(1),
    width,
    ...shown,
  }),
  /** One metric counted by two fields at once: rows by one, columns by the other, with totals. */
  z.object({
    kind: z.literal('crossTable'),
    id: key,
    caption: z.string().min(1),
    metric: key,
    rows: key,
    rowLabel: z.string().min(1),
    columns: key,
    maxColumns: z.number().int().min(1).max(6).default(3),
    width,
    ...shown,
  }),
  /**
   * A what-if grid for planning: what next year opens at for each rate of loss (rows) and each
   * number of newcomers (columns). A cell is `base` less the rate's share of it, plus the
   * newcomers. The rates and the newcomer counts are lists the user can edit. `rate` adds a first
   * row at the rate the data itself points to, and cells that reach `target` are marked.
   */
  z.object({
    kind: z.literal('whatIf'),
    id: key,
    caption: z.string().min(1),
    /** The metric the losses come out of, such as students who could return. */
    base: key,
    /** A list setting of rates of loss, in percent. */
    rates: key,
    /** A list setting of numbers added back, such as new students. */
    adds: key,
    /** A rate metric worked out from the data, shown as the first row. */
    rate: key.optional(),
    rateLabel: z.string().min(1).default('From this data'),
    /** A metric holding the number to reach. */
    target: key.optional(),
    rowLabel: z.string().min(1).default('Rate'),
    lossLabel: z.string().min(1).default('Lost'),
    /** Column heading for each number added: "{n}" is the number. */
    addLabel: z.string().min(1).default('With {n} new'),
    ...shown,
  }),
  /** Sentences written from the numbers. */
  z.object({ kind: z.literal('facts'), id: key, title: z.string().min(1), items: z.array(factSchema).min(1), ...shown }),
  /** A section the user writes. */
  z.object({ kind: z.literal('narrative'), id: key, title: z.string().min(1), prompt: z.string().optional(), ...shown }),
]);

export const viewSchema = z.object({
  /** One line shown under the period choice on step 1. */
  summary: z.string().min(1),
  /** A name for this choice in place of Monthly, Quarterly or Annual: "Whole file", for a file that is one summary with no dates. */
  label: z.string().min(1).optional(),
  /**
   * The date field that places rows in this view's periods. Left out for a file that is one
   * summary with no dates: every row then counts toward the period that holds the day it was loaded.
   */
  dateField: key.optional(),
  /** Fields this view cannot do without. A file lacking one gets a message instead of the report. */
  needs: z.array(key).optional(),
  /** Small line above the headline, such as "Monthly ticket report". */
  kicker: z.string().optional(),
  /** The headline. Defaults to the report type and the period. */
  title: z.string().default('{template}: {period}'),
  /** The opening paragraph, written from the numbers. Given a list, the first one whose numbers are all there is used. */
  standfirst: z.union([z.string(), z.array(z.string().min(1)).min(1)]).optional(),
  /** Small print at the foot of the page. */
  notes: z.array(z.string()).default([]),
  blocks: z.array(blockSchema),
});

export const VIEW_KEYS = ['monthly', 'quarterly', 'annual'] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];

export const VIEW_LABELS: Record<ViewKey, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
};

export const templateSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, 'must be lowercase letters, digits and hyphens'),
  name: z.string().min(1),
  description: z.string().min(1),
  version: z.number().int().min(1),
  /** Which small picture the card shows on step 1. */
  thumb: z.enum(['bars', 'rows']).default('bars'),
  /** Where its data usually comes from, shown on the card. */
  source: z.string().optional(),
  /**
   * Report types that read different exports of the same thing share a family. Step 1 offers
   * the family as one choice, and the app picks the member whose columns a file has.
   */
  family: z
    .object({
      /** The name on the shared card, such as "Attendance". */
      name: z.string().min(1),
      /** What the shared card says. Taken from the first member that has one. */
      description: z.string().min(1).optional(),
      /** Members are tried and listed in this order. The first is what a new report starts as. */
      order: z.number().int().default(0),
      /** What a file this member reads is called once recognised, such as "a list of absences". */
      reads: z.string().min(1).optional(),
    })
    .optional(),
  /** Name offered for a new dataset of this type, such as "Help desk tickets". Defaults to the template name. */
  datasetName: z.string().min(1).optional(),
  /** Whether new data is kept on the computer or held for the session only, unless the user chooses otherwise. */
  defaultRetention: z.enum(['keep', 'session']).default('keep'),
  /**
   * Count whole months only. The first month in the data is left out unless the data starts on its
   * first day, and quarterly and annual reports stop at the last finished month. Right for counted
   * events from a rolling export, where a part-month would look like a quiet one.
   */
  completeMonths: z.boolean().default(false),
  /**
   * The figures begin on the first date in the file, not at the start of its month. Right for a
   * list of events where every day matters, such as absences: the weeks before a file begins are
   * then shown as not covered, not as weeks with none.
   */
  startsAtFirstDate: z.boolean().default(false),
  /**
   * The file may have a title line above its column headings, as a workbook kept by hand often
   * does. Where a sheet's first filled row has one filled cell and the next has several, the
   * second is read as the headings.
   */
  titleLine: z.boolean().default(false),
  /**
   * The workbook keeps one tab for each stretch of time (a tab a month). Every tab that has the
   * required columns is read as one set of rows. Each tab's headings are matched on their own,
   * so they may differ from tab to tab. Only the template's fields are carried over.
   */
  everyTab: z.boolean().default(false),
  /** The colour scheme reports of this type start with: default, cds, primary, grayscale, evergreen or plum. */
  defaultScheme: z.string().optional(),
  fields: z.array(fieldSchema).min(1),
  /** Date fields whose latest value marks how far the data runs. Defaults to each view's own date field. */
  asOfFields: z.array(key).default([]),
  /**
   * Only rows passing this test count toward how far the data runs. For a budget file that already
   * holds rows for months to come, the test is "has an actual amount". Uses the file's own fields.
   */
  asOfWhere: filterSchema.optional(),
  settings: z.array(settingSchema).default([]),
  derived: z.array(derivedSchema).default([]),
  metrics: z.array(metricSchema).default([]),
  views: z
    .object({
      monthly: viewSchema.optional(),
      quarterly: viewSchema.optional(),
      annual: viewSchema.optional(),
    })
    .strict(),
});

export type Template = z.infer<typeof templateSchema>;
export type TemplateField = z.infer<typeof fieldSchema>;
export type TemplateView = z.infer<typeof viewSchema>;
export type Setting = z.infer<typeof settingSchema>;
export type Derived = z.infer<typeof derivedSchema>;
export type Metric = z.infer<typeof metricSchema>;
export type Block = z.infer<typeof blockSchema>;
export type Fact = z.infer<typeof factSchema>;
export type BlockOf<K extends Block['kind']> = Extract<Block, { kind: K }>;

/** The value of a keywordRules setting: the first rule with a keyword found in the text wins. */
export interface KeywordRule {
  label: string;
  keywords: string[];
}

const keywordRulesSchema = z.array(z.object({ label: z.string().min(1), keywords: z.array(z.string()) }));

/** The value of an amounts setting: a number for each named group. Zero means not typed in yet. */
export interface Amount {
  label: string;
  value: number;
}

const amountsSchema = z.array(z.object({ label: z.string(), value: z.number().min(0) }));

/** Checks that a setting's value has the shape its type promises. Returns a problem, or null. */
export function checkSettingValue(setting: Setting, value: unknown): string | null {
  switch (setting.type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : 'must be a number';
    case 'text':
      return typeof value === 'string' ? null : 'must be text';
    case 'boolean':
      return typeof value === 'boolean' ? null : 'must be true or false';
    case 'month':
      return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 12
        ? null
        : 'must be a month number from 1 to 12';
    case 'choice':
      return typeof value === 'string' && (setting.options ?? []).includes(value)
        ? null
        : 'must be one of its options';
    case 'list':
      return Array.isArray(value) && value.every((item) => typeof item === 'string') ? null : 'must be a list of text';
    case 'keywordRules':
      return keywordRulesSchema.safeParse(value).success ? null : 'must be a list of rules, each with a label and keywords';
    case 'amounts':
      return amountsSchema.safeParse(value).success ? null : 'must be a list of names, each with a number of zero or more';
  }
}

/** Every field and setting a filter mentions. */
function filterRefs(filter: Filter, fields: Set<string>, settings: Set<string>): void {
  if ('all' in filter) return filter.all.forEach((f) => filterRefs(f, fields, settings));
  if ('any' in filter) return filter.any.forEach((f) => filterRefs(f, fields, settings));
  if ('not' in filter) return filterRefs(filter.not, fields, settings);
  fields.add(filter.field);
  const values = Array.isArray(filter.value) ? filter.value : [filter.value];
  for (const value of values) {
    if (typeof value === 'object' && value !== null && 'setting' in value) settings.add(value.setting);
    if (typeof value === 'object' && value !== null && 'field' in value) fields.add(value.field);
  }
}

export type ValidationResult =
  | { ok: true; template: Template }
  | { ok: false; problems: string[] };

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

/** Checks one template. Problems are written for the person editing the template file. */
export function validateTemplate(raw: unknown): ValidationResult {
  const parsed = templateSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((issue) => {
        const where = issue.path.length ? issue.path.join('.') : 'template';
        return `${where}: ${issue.message}`;
      }),
    };
  }

  const template = parsed.data;
  const problems: string[] = [];

  const fieldKeys = template.fields.map((f) => f.key);
  const derivedKeys = template.derived.map((d) => d.key);
  for (const name of duplicates([...fieldKeys, ...derivedKeys])) {
    problems.push(`fields: "${name}" is used more than once across fields and derived fields`);
  }
  for (const name of duplicates(template.metrics.map((m) => m.key))) {
    problems.push(`metrics: "${name}" is used more than once`);
  }
  for (const name of duplicates(template.settings.map((s) => s.key))) {
    problems.push(`settings: "${name}" is used more than once`);
  }
  for (const field of template.fields) {
    if (field.share && field.type !== 'number') problems.push(`fields.${field.key}: only a number field can be a share`);
    if (field.matchByHand && field.required) problems.push(`fields.${field.key}: a required field cannot be left for the user to match`);
    if (field.mergeKey && field.matchByHand) problems.push(`fields.${field.key}: a merge key cannot be left for the user to match`);
  }

  // Everything a template mentions must exist: a typo should fail here, not show as an empty report.
  const settingByKey = new Map(template.settings.map((s) => [s.key, s]));
  for (const setting of template.settings) {
    const problem = checkSettingValue(setting, setting.default);
    if (problem) problems.push(`settings.${setting.key}.default: ${problem}`);
  }
  const available = new Set(fieldKeys);
  const needField = (where: string, name: string | undefined) => {
    if (name !== undefined && !available.has(name)) problems.push(`${where}: "${name}" is not a field in this template`);
  };
  const needSetting = (where: string, name: string, type?: Setting['type']) => {
    const setting = settingByKey.get(name);
    if (!setting) problems.push(`${where}: "${name}" is not a setting in this template`);
    else if (type && setting.type !== type) problems.push(`${where}: setting "${name}" must be of type ${type}`);
  };
  const needFilter = (where: string, filter: Filter | undefined) => {
    if (!filter) return;
    const fields = new Set<string>();
    const settings = new Set<string>();
    filterRefs(filter, fields, settings);
    fields.forEach((name) => needField(where, name));
    settings.forEach((name) => needSetting(where, name));
  };

  // A derived field may use the file's fields and the derived fields above it.
  for (const d of template.derived) {
    const where = `derived.${d.key}`;
    switch (d.kind) {
      case 'keywordClass':
        d.sources.forEach((name) => needField(where, name));
        needSetting(where, d.rulesSetting, 'keywordRules');
        if (d.fallbackSetting) needSetting(where, d.fallbackSetting, 'text');
        break;
      case 'duration':
        needField(where, d.from);
        needField(where, d.to);
        break;
      case 'bucket':
        needField(where, d.source);
        if (d.labels.length !== d.edges.length + 1) problems.push(`${where}: needs one more label than edges`);
        if (d.edges.some((edge, i) => i > 0 && edge <= d.edges[i - 1])) problems.push(`${where}: edges must increase`);
        break;
      case 'valueMap':
      case 'scale':
        needField(where, d.source);
        break;
      case 'valueWhen':
        needField(where, d.source);
        needFilter(where, d.where);
        break;
      case 'age':
        needField(where, d.from);
        break;
      case 'combine':
        needField(where, d.left);
        needField(where, d.right);
        break;
      case 'weekday':
      case 'split':
        needField(where, d.source);
        break;
      case 'join':
        d.sources.forEach((name) => needField(where, name));
        break;
      case 'usualFor':
        needField(where, d.source);
        needField(where, d.by);
        break;
      case 'emailDomainClass':
        needField(where, d.source);
        needSetting(where, d.domainSetting, 'text');
        break;
    }
    available.add(d.key);
  }

  const metricByKey = new Map(template.metrics.map((m) => [m.key, m]));
  for (const m of template.metrics) {
    const where = `metrics.${m.key}`;
    needField(where, m.dateField);
    (m.needs ?? []).forEach((name) => needField(where, name));
    needFilter(where, m.where);
    if ('field' in m) needField(where, m.field);
    if (m.kind === 'share') needFilter(where, m.of);
    if (m.kind === 'pointInTime') {
      needField(where, m.startField);
      needField(where, m.endField);
    }
    if (m.kind === 'ratio') {
      for (const part of [m.numerator, m.denominator]) {
        const other = metricByKey.get(part);
        if (!other) problems.push(`${where}: "${part}" is not a metric in this template`);
        else if (other.kind === 'ratio' || other.kind === 'groupsMeeting' || other.kind === 'clusters') {
          problems.push(`${where}: "${part}" cannot be used inside a ratio; use plain metrics`);
        }
      }
    }
    if (m.kind === 'setting') needSetting(where, m.setting, 'number');
    if (m.kind === 'entered') {
      needSetting(where, m.setting, 'amounts');
      needField(where, m.by);
      if (m.times !== undefined) {
        const other = metricByKey.get(m.times);
        if (!other) problems.push(`${where}: "${m.times}" is not a metric in this template`);
        else if (other.kind === 'entered') problems.push(`${where}: "${m.times}" cannot be another typed-in number`);
      }
    }
    if (m.kind === 'difference') {
      for (const part of [m.of, m.minus]) {
        const other = metricByKey.get(part);
        if (!other) problems.push(`${where}: "${part}" is not a metric in this template`);
        else if (other.kind === 'groupsMeeting' || other.kind === 'clusters') {
          problems.push(`${where}: "${part}" cannot be used inside a difference; use plain metrics`);
        }
      }
    }
    if (m.kind === 'perMonth') {
      const other = metricByKey.get(m.metric);
      if (!other) problems.push(`${where}: "${m.metric}" is not a metric in this template`);
      else if (other.kind === 'perMonth') problems.push(`${where}: "${m.metric}" is already a monthly average`);
      else if (other.kind === 'clusters') problems.push(`${where}: "${m.metric}" is a count of clusters, which has no monthly average`);
    }
    if (m.kind === 'clusters') {
      m.by.forEach((name) => needField(where, name));
      if (typeof m.size === 'object') needSetting(where, m.size.setting, 'number');
      if (typeof m.days === 'object') needSetting(where, m.days.setting, 'number');
    }
    if (m.kind === 'groupsMeeting') {
      needField(where, m.by);
      const other = metricByKey.get(m.metric);
      if (!other) problems.push(`${where}: "${m.metric}" is not a metric in this template`);
      else if (other.kind === 'groupsMeeting' || other.kind === 'clusters') problems.push(`${where}: "${m.metric}" cannot be another group count`);
      if (typeof m.value === 'object') needSetting(where, m.value.setting, 'number');
      if (m.atLeast) {
        const floor = metricByKey.get(m.atLeast.metric);
        if (!floor) problems.push(`${where}: "${m.atLeast.metric}" is not a metric in this template`);
        else if (floor.kind === 'groupsMeeting') problems.push(`${where}: "${m.atLeast.metric}" cannot be another group count`);
      }
    }
  }
  // A question is matched to a figure by its words, so no wording may point at two figures.
  const wordings = new Map<string, string>();
  for (const m of template.metrics) {
    for (const ask of m.asks ?? []) {
      const wording = phraseKey(ask);
      const taken = wordings.get(wording);
      if (wording === '') problems.push(`metrics.${m.key}.asks: "${ask}" has only small words, which the app leaves out when it reads a question`);
      else if (taken !== undefined && taken !== m.key) problems.push(`metrics.${m.key}.asks: "${ask}" is already listed under "${taken}"`);
      else wordings.set(wording, m.key);
    }
  }
  for (const m of template.metrics) {
    const taken = wordings.get(phraseKey(m.label));
    // Two metrics that share a name (one counted across groups, one within) are one figure to the reader.
    const twin = taken !== undefined && phraseKey(template.metrics.find((other) => other.key === taken)!.label) === phraseKey(m.label);
    if (taken !== undefined && taken !== m.key && !twin) {
      problems.push(`metrics.${taken}.asks: one of its wordings is the name of "${m.key}" (${m.label})`);
    }
  }
  // A metric worked out from other metrics must not lead back to itself.
  const partsOf = (m: Metric): string[] =>
    m.kind === 'ratio'
      ? [m.numerator, m.denominator]
      : m.kind === 'difference'
        ? [m.of, m.minus]
        : m.kind === 'perMonth'
          ? [m.metric]
          : m.kind === 'groupsMeeting'
            ? [m.metric, ...(m.atLeast ? [m.atLeast.metric] : [])]
            : m.kind === 'entered' && m.times !== undefined
              ? [m.times]
              : [];
  const settled = new Set<string>();
  const loops = (name: string, trail: string[]): boolean => {
    if (trail.includes(name)) return true;
    const m = metricByKey.get(name);
    if (!m || settled.has(name)) return false;
    const found = partsOf(m).some((part) => loops(part, [...trail, name]));
    if (!found) settled.add(name);
    return found;
  };
  for (const m of template.metrics) {
    if (loops(m.key, [])) problems.push(`metrics.${m.key}: is worked out from itself`);
  }
  template.asOfFields.forEach((name) => needField('asOfFields', name));
  if (template.asOfWhere) {
    const fields = new Set<string>();
    const settings = new Set<string>();
    filterRefs(template.asOfWhere, fields, settings);
    fields.forEach((name) => {
      if (!fieldKeys.includes(name)) problems.push(`asOfWhere: "${name}" is not a field from the file`);
    });
    settings.forEach((name) => needSetting('asOfWhere', name));
  }

  const views = VIEW_KEYS.filter((v) => template.views[v]);
  if (views.length === 0) {
    problems.push('views: at least one of monthly, quarterly or annual is needed');
  }
  const known = new Set([...fieldKeys, ...derivedKeys]);
  for (const v of views) {
    const view = template.views[v]!;
    if (view.dateField !== undefined && !known.has(view.dateField)) {
      problems.push(`views.${v}.dateField: "${view.dateField}" is not a field in this template`);
    }
    (view.needs ?? []).forEach((name) => needField(`views.${v}.needs`, name));
    for (const name of duplicates(view.blocks.map((b) => b.id))) {
      problems.push(`views.${v}.blocks: "${name}" is used more than once`);
    }
    const needMetric = (where: string, name: string) => {
      if (!metricByKey.has(name)) problems.push(`${where}: "${name}" is not a metric in this template`);
    };
    for (const block of view.blocks) {
      const where = `views.${v}.blocks.${block.id}`;
      (block.needs ?? []).forEach((name) => needField(where, name));
      if (block.needsValue) needMetric(where, block.needsValue);
      if (block.showWhen) needSetting(where, block.showWhen, 'boolean');
      switch (block.kind) {
        case 'keyFigures':
          block.figures.forEach((figure) => {
            needMetric(where, figure.metric);
            if (figure.needsValue) needMetric(where, figure.needsValue);
            (figure.needs ?? []).forEach((name) => needField(where, name));
          });
          break;
        case 'columns':
        case 'lines':
          block.series.forEach((series) => {
            needMetric(where, series.metric);
            needFilter(where, series.where);
          });
          break;
        case 'columnsAndLine':
          needMetric(where, block.columns.metric);
          needMetric(where, block.line.metric);
          break;
        case 'periodTable':
          block.columns.forEach((column) => needMetric(where, column.metric));
          needField(where, block.by);
          break;
        case 'heatTable':
          needMetric(where, block.metric);
          needField(where, block.by);
          block.columns.forEach((column) => needMetric(where, column.metric));
          break;
        case 'bars':
          needMetric(where, block.metric);
          needField(where, block.by);
          break;
        case 'table':
          block.columns.forEach((column) => {
            needMetric(where, column.metric);
            if (column.needsValue) needMetric(where, column.needsValue);
          });
          needField(where, block.by);
          break;
        case 'whatIf':
          needMetric(where, block.base);
          if (block.rate) needMetric(where, block.rate);
          if (block.target) needMetric(where, block.target);
          needSetting(where, block.rates, 'list');
          needSetting(where, block.adds, 'list');
          break;
        case 'clusters':
          needMetric(where, block.metric);
          if (metricByKey.has(block.metric) && metricByKey.get(block.metric)!.kind !== 'clusters') {
            problems.push(`${where}: "${block.metric}" is not a count of clusters`);
          }
          needFilter(where, block.also?.where);
          for (const field of block.also?.needs ?? []) needField(where, field);
          break;
        case 'crossTable':
          needMetric(where, block.metric);
          needField(where, block.rows);
          needField(where, block.columns);
          break;
        case 'facts':
          for (const item of block.items) {
            (item.needs ?? []).forEach((name) => needField(where, name));
            if (item.when) needMetric(where, item.when.metric);
            if (item.group) {
              needMetric(where, item.group.metric);
              needField(where, item.group.by);
              if (item.group.atLeast) needMetric(where, item.group.atLeast.metric);
            }
          }
          break;
      }
    }
  }

  return problems.length ? { ok: false, problems } : { ok: true, template };
}

/** The ways a view's opening paragraph can be written, best first. */
export function standfirsts(view: TemplateView): string[] {
  return view.standfirst === undefined ? [] : typeof view.standfirst === 'string' ? [view.standfirst] : view.standfirst;
}

/** What a period choice is called: Monthly, Quarterly, Annual, or the template's own name for it. */
export function viewLabel(template: Template, view: ViewKey): string {
  return template.views[view]?.label ?? VIEW_LABELS[view];
}

export function viewsOf(template: Template): ViewKey[] {
  return VIEW_KEYS.filter((v) => template.views[v]);
}
