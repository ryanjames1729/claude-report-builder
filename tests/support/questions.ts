import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { parseCsvText } from '../../src/data/parse';
import { createEngine, type Engine } from '../../src/engine/evaluate';
import type { Period } from '../../src/engine/periods';
import { askable, matchQuestion } from '../../src/engine/questions';
import { validateTemplate, type Template, type ViewKey } from '../../src/templates/schema';

/** A template file as written, before it is checked. */
export const rawTemplate = (id: string) => JSON.parse(readFileSync(new URL(`../../templates/${id}.json`, import.meta.url), 'utf8'));

export function loadTemplate(id: string): Template {
  const loaded = validateTemplate(rawTemplate(id));
  if (!loaded.ok) throw new Error(loaded.problems.join('; '));
  return loaded.template;
}

/** The text of a made-up file in `samples/`. */
export const sample = (name: string) => readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8');

/** An engine on CSV text, with its columns matched the way the app matches them. */
export function engineFor(template: Template, viewKey: ViewKey, csv: string, settings?: Record<string, unknown>): Engine {
  const table = parseCsvText(csv);
  const data = applyMapping(template.fields, autoMatch(template.fields, table.columns), table);
  return createEngine({ template, viewKey, data, settings, loadedAt: Date.UTC(2026, 11, 1) });
}

/** What a question must come to: the figure, and optionally the earlier period and whether it is one to write. */
export type Expected = [question: string, metric: string | null, compare?: 'previous' | 'yearEarlier', write?: boolean];

/** One test for each question in a table: it must be matched to the figure given, or to none. */
export function checkQuestions(engine: Engine, period: Period, table: Expected[]) {
  const figures = askable(engine, period);
  for (const [question, metric, compare = 'previous', write = false] of table) {
    it(`“${question}” → ${metric ?? 'no figure'}`, () => {
      expect(matchQuestion(question, figures)).toEqual({ metric, compare, write });
    });
  }
}
