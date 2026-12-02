import type { Value } from '../data/coerce';
import type { RowSet } from '../data/merge';
import type { Derived, KeywordRule, Template } from '../templates/schema';
import { isBlank, matches, type Row, type Settings } from './filter';

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;

function text(value: Value | undefined): string {
  if (value === null || value === undefined) return '';
  return Array.isArray(value) ? value.join(', ') : String(value);
}

/**
 * The label of the first rule with a keyword found anywhere in the text. Rules are tried
 * top to bottom, keywords are trimmed, and case is ignored. A keyword matches inside a
 * longer word ("print" matches "printer"), which is what keeps rule lists short.
 */
export function classifyByKeywords(haystack: string, rules: KeywordRule[], fallback: string): string {
  const lower = haystack.toLowerCase();
  for (const rule of rules) {
    for (const keyword of rule.keywords) {
      const needle = keyword.trim().toLowerCase();
      if (needle && lower.includes(needle)) return rule.label;
    }
  }
  return fallback;
}

function derive(d: Derived, row: Row, settings: Settings, asOf: number): Value {
  switch (d.kind) {
    case 'keywordClass': {
      const haystack = d.sources.map((source) => text(row[source])).join(' ');
      if (d.emptyWhenBlank && haystack.trim() === '') return null;
      const fallback = d.fallbackSetting ? String(settings[d.fallbackSetting] ?? d.fallback) : d.fallback;
      return classifyByKeywords(haystack, (settings[d.rulesSetting] as KeywordRule[]) ?? [], fallback);
    }
    case 'duration': {
      const from = row[d.from];
      const to = row[d.to];
      return typeof from === 'number' && typeof to === 'number' ? (to - from) / UNIT_MS[d.unit] : null;
    }
    case 'age': {
      const from = row[d.from];
      if (typeof from !== 'number') return null;
      const unit = UNIT_MS[d.unit];
      // Whole days count calendar days, so a ticket opened late yesterday is one day old this morning.
      return d.whole ? Math.floor(asOf / unit) - Math.floor(from / unit) : (asOf - from) / unit;
    }
    case 'bucket': {
      const value = row[d.source];
      if (typeof value !== 'number') return null;
      const at = d.edges.findIndex((edge) => value <= edge);
      return d.labels[at === -1 ? d.labels.length - 1 : at];
    }
    case 'valueMap': {
      const value = row[d.source];
      if (isBlank(value)) return d.fallback ?? null;
      const key = text(value).trim();
      const hit = d.map[key] ?? Object.entries(d.map).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
      return hit ?? d.fallback ?? key;
    }
    case 'valueWhen':
      return matches(d.where, row, settings) ? (row[d.source] ?? null) : null;
    case 'combine': {
      const left = row[d.left];
      const right = row[d.right];
      if (typeof left !== 'number' || typeof right !== 'number') return null;
      if (d.op === 'add') return left + right;
      if (d.op === 'subtract') return left - right;
      if (d.op === 'multiply') return left * right;
      return right === 0 ? null : left / right;
    }
    case 'scale': {
      const value = row[d.source];
      return typeof value === 'number' ? (value * d.multiplyBy) / d.divideBy : null;
    }
    case 'emailDomainClass': {
      const value = row[d.source];
      if (typeof value !== 'string' || !value.includes('@')) return null;
      const domain = value.slice(value.lastIndexOf('@') + 1).trim().toLowerCase();
      const wanted = String(settings[d.domainSetting] ?? '').trim().toLowerCase();
      return wanted !== '' && (domain === wanted || domain.endsWith(`.${wanted}`)) ? d.match : d.other;
    }
  }
}

/** Turns stored rows into records and adds the template's derived fields, in the order they are written. */
export function deriveRows(template: Template, data: RowSet, settings: Settings, asOf: number): Row[] {
  return data.rows.map((values) => {
    const row: Row = {};
    data.fieldKeys.forEach((key, i) => (row[key] = values[i]));
    for (const d of template.derived) row[d.key] = derive(d, row, settings, asOf);
    return row;
  });
}

/** The latest moment in the given date fields: how far the data runs. */
export function latestMoment(data: RowSet, fields: string[]): number | null {
  const columns = fields.map((field) => data.fieldKeys.indexOf(field)).filter((i) => i !== -1);
  let latest: number | null = null;
  for (const row of data.rows) {
    for (const i of columns) {
      const value = row[i];
      if (typeof value === 'number' && (latest === null || value > latest)) latest = value;
    }
  }
  return latest;
}
