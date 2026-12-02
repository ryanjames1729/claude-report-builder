import { z } from 'zod';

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
  /** Rows from a later file replace rows with the same value in this field. At most one per template. */
  mergeKey: z.boolean().default(false),
  /** Column names that usually hold this field, used to match columns automatically. */
  aliases: z.array(z.string()).default([]),
  help: z.string().optional(),
});

export const settingSchema = z.object({
  key,
  label: z.string().min(1),
  type: z.enum(['number', 'text', 'boolean', 'month', 'choice', 'list', 'keywordRules']),
  default: z.unknown(),
  unit: z.string().optional(),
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
  format: z.enum(['number', 'percent', 'hours', 'days', 'currency']).default('number'),
  decimals: z.number().int().min(0).max(4).default(0),
  /** Which direction is good news, for colouring changes. */
  better: z.enum(['up', 'down', 'neither']).default('neither'),
};

export const metricSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count'), ...metricBase }),
  z.object({ kind: z.literal('sum'), field: key, ...metricBase }),
  z.object({ kind: z.literal('mean'), field: key, ...metricBase }),
  z.object({ kind: z.literal('median'), field: key, ...metricBase }),
  z.object({ kind: z.literal('percentile'), field: key, p: z.number().min(0).max(100), ...metricBase }),
  /** Rows meeting `of`, as a share of the rows in scope. */
  z.object({ kind: z.literal('share'), of: filterSchema, ...metricBase }),
  /** One metric divided by another. */
  z.object({ kind: z.literal('ratio'), numerator: key, denominator: key, ...metricBase }),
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

export const blockSchema = z
  .object({
    id: key,
    kind: z.enum(['keyFigures', 'chart', 'table', 'heatTable', 'facts', 'narrative']),
    title: z.string().optional(),
  })
  .loose();

export const viewSchema = z.object({
  /** One line shown under the period choice on step 1. */
  summary: z.string().min(1),
  /** The date field that places rows in this view's periods. */
  dateField: key,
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
  /** Name offered for a new dataset of this type, such as "Help desk tickets". Defaults to the template name. */
  datasetName: z.string().min(1).optional(),
  /** Whether new data is kept on the computer or held for the session only, unless the user chooses otherwise. */
  defaultRetention: z.enum(['keep', 'session']).default('keep'),
  fields: z.array(fieldSchema).min(1),
  /** Date fields whose latest value marks how far the data runs. Defaults to each view's own date field. */
  asOfFields: z.array(key).default([]),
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

/** The value of a keywordRules setting: the first rule with a keyword found in the text wins. */
export interface KeywordRule {
  label: string;
  keywords: string[];
}

const keywordRulesSchema = z.array(z.object({ label: z.string().min(1), keywords: z.array(z.string()) }));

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
  if (template.fields.filter((f) => f.mergeKey).length > 1) {
    problems.push('fields: only one field can be the merge key');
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
        else if (other.kind === 'ratio' || other.kind === 'groupsMeeting') {
          problems.push(`${where}: "${part}" cannot be used inside a ratio; use plain metrics`);
        }
      }
    }
    if (m.kind === 'groupsMeeting') {
      needField(where, m.by);
      const other = metricByKey.get(m.metric);
      if (!other) problems.push(`${where}: "${m.metric}" is not a metric in this template`);
      else if (other.kind === 'groupsMeeting') problems.push(`${where}: "${m.metric}" cannot be another group count`);
      if (typeof m.value === 'object') needSetting(where, m.value.setting, 'number');
    }
  }
  template.asOfFields.forEach((name) => needField('asOfFields', name));

  const views = VIEW_KEYS.filter((v) => template.views[v]);
  if (views.length === 0) {
    problems.push('views: at least one of monthly, quarterly or annual is needed');
  }
  const known = new Set([...fieldKeys, ...derivedKeys]);
  for (const v of views) {
    const view = template.views[v]!;
    if (!known.has(view.dateField)) {
      problems.push(`views.${v}.dateField: "${view.dateField}" is not a field in this template`);
    }
    for (const name of duplicates(view.blocks.map((b) => b.id))) {
      problems.push(`views.${v}.blocks: "${name}" is used more than once`);
    }
  }

  return problems.length ? { ok: false, problems } : { ok: true, template };
}

export function viewsOf(template: Template): ViewKey[] {
  return VIEW_KEYS.filter((v) => template.views[v]);
}
