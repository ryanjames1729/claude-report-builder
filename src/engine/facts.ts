import type { Fact, Filter } from '../templates/schema';
import { BLANK_GROUP, type Engine } from './evaluate';
import { formatCount, formatDay, formatValue } from './format';
import { shiftPeriod, yearEarlier, type Period } from './periods';

/** What a sentence is written about: a period, and optionally one group within it. */
export interface TextScope {
  engine: Engine;
  period: Period;
  /** Name of the group the sentence is about, for {group}. */
  group?: string;
  /** Narrows every number in the sentence, for example to one topic. */
  where?: Filter;
}

type When = 'current' | 'previous' | 'yearEarlier';

export function periodAt(scope: TextScope, when: When): Period {
  const { engine, period } = scope;
  if (when === 'previous') return shiftPeriod(period, -1, engine.yearStart);
  if (when === 'yearEarlier') return yearEarlier(period, engine.yearStart);
  return period;
}

function periodText(period: Period, part: string | undefined): string | null {
  if (part === undefined) return period.label;
  if (part === 'name') return period.name;
  if (part === 'short') return period.shortLabel;
  return null;
}

function hasMetric(engine: Engine, key: string): boolean {
  return engine.template.metrics.some((m) => m.key === key);
}

/** Works out one placeholder. Null means the text cannot be written. */
function resolve(token: string, scope: TextScope): string | null {
  const { engine } = scope;
  const [head, ...args] = token.split('|').map((part) => part.trim());

  if (head === 'group') return scope.group ?? null;
  if (head === 'template') return engine.template.name;
  if (head === 'asOf') return formatDay(engine.asOf);
  if (head === 'rowCount') return formatCount(engine.rows.length);
  if (head.startsWith('setting.')) {
    const value = engine.settings[head.slice(8)];
    return typeof value === 'number' ? formatCount(value) : typeof value === 'string' ? value : null;
  }

  // {trend:opened|up from|down from|level with} picks its words by how the metric moved.
  if (head.startsWith('trend:')) {
    const key = head.slice(6);
    if (!hasMetric(engine, key) || args.length !== 3) return null;
    const earlier = periodAt(scope, 'previous');
    // No comparison where there is nothing to compare with, or where part of a period would be set against a whole one.
    if (!engine.covers(earlier) || !engine.comparable(key, scope.period, earlier)) return null;
    const now = engine.value(key, scope.period, scope.where).value;
    const before = engine.value(key, earlier, scope.where).value;
    if (now === null || before === null) return null;
    return now > before ? args[0] : now < before ? args[1] : args[2];
  }

  const [name, part] = head.split('.');
  if (name === 'period' || name === 'previous' || name === 'yearEarlier') {
    const period = periodAt(scope, name === 'period' ? 'current' : name);
    // {period.months} is the part the figures cover ("October and November"); {period.through} is its last day.
    if (part === 'months' || part === 'through') {
      const covered = engine.coverage(period);
      if (!covered) return null;
      return part === 'months' ? covered.label : formatDay(covered.end - 1);
    }
    return periodText(period, part);
  }

  // {opened}, {opened@previous}, {noReplyLogged.hits}
  const [key, when = 'current'] = name.split('@');
  if (!hasMetric(engine, key) || (when !== 'current' && when !== 'previous' && when !== 'yearEarlier')) return null;
  const metric = engine.template.metrics.find((m) => m.key === key)!;
  // A period the data does not reach has no figure to quote, not a zero.
  if (!engine.covers(periodAt(scope, when))) return null;
  const result = engine.value(key, periodAt(scope, when), scope.where);
  if (part === 'hits') return result.hits === undefined ? null : formatCount(result.hits);
  if (part === 'rows') return formatCount(result.rows);
  if (part !== undefined || result.value === null) return null;
  return formatValue(metric, result.value);
}

/**
 * Fills the placeholders in a piece of text. Returns null when any of them has no value,
 * so a sentence is either complete or absent, never "null tickets".
 */
export function fillText(text: string, scope: TextScope): string | null {
  let missing = false;
  let filled = text;
  // Innermost placeholders first, so one can sit inside another's wording:
  // {trend:open|up from {open@previous}|down from {open@previous}|unchanged}
  for (let pass = 0; pass < 4 && /\{[^{}]+\}/.test(filled); pass++) {
    filled = filled.replace(/\{([^{}]+)\}/g, (_, token: string) => {
      const value = resolve(token, scope);
      if (value === null) missing = true;
      return value ?? '';
    });
  }
  return missing ? null : filled;
}

function test(value: number, op: 'lt' | 'lte' | 'gt' | 'gte', threshold: number): boolean {
  return op === 'lt' ? value < threshold : op === 'lte' ? value <= threshold : op === 'gt' ? value > threshold : value >= threshold;
}

/** Picks the group a sentence is about, or null if no group qualifies. */
function chooseGroup(group: NonNullable<Fact['group']>, engine: Engine, period: Period): string | null {
  const excluded = new Set([BLANK_GROUP, ...group.exclude].map((name) => name.toLowerCase()));
  const candidates = engine
    .breakdown(group.metric, period, group.by)
    .filter((g) => g.result.value !== null && !excluded.has(g.name.toLowerCase()))
    .filter((g) => {
      if (!group.atLeast) return true;
      const size = engine.value(group.atLeast.metric, period, { field: group.by, op: 'eq', value: g.name }).value;
      return size !== null && size >= group.atLeast.value;
    });
  if (candidates.length === 0) return null;
  // The breakdown is largest first.
  return (group.pick === 'highest' ? candidates[0] : candidates[candidates.length - 1]).name;
}

export interface WrittenFact {
  /** Position of the template item that wrote this sentence, which stays the same from period to period. */
  index: number;
  text: string;
}

/** Writes the sentences that can be written for a period, in order. */
export function writeFacts(items: Fact[], engine: Engine, period: Period): string[] {
  return writeFactItems(items, engine, period).map((fact) => fact.text);
}

export function writeFactItems(items: Fact[], engine: Engine, period: Period): WrittenFact[] {
  const sentences: WrittenFact[] = [];
  for (const [index, item] of items.entries()) {
    if (item.needs?.some((field) => !engine.hasField(field))) continue;
    const scope: TextScope = { engine, period };
    if (item.group) {
      const name = chooseGroup(item.group, engine, period);
      if (name === null) continue;
      scope.group = name;
      scope.where = { field: item.group.by, op: 'eq', value: name };
    }
    if (item.when) {
      const result = engine.value(item.when.metric, period, scope.where);
      const value = item.when.part === 'hits' ? (result.hits ?? null) : item.when.part === 'rows' ? result.rows : result.value;
      if (value === null || !test(value, item.when.op, item.when.value)) continue;
    }
    const sentence = fillText(item.text, scope) ?? (item.otherwise ? fillText(item.otherwise, scope) : null);
    if (sentence !== null) sentences.push({ index, text: sentence });
  }
  return sentences;
}
