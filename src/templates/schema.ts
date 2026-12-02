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
  type: z.enum(['number', 'text', 'boolean', 'month', 'choice', 'keywordRules']),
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
  /** Rows "open" at the end of the period: started on or before it and not ended by then. */
  z.object({ kind: z.literal('pointInTime'), startField: key, endField: key, ...metricBase }),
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
