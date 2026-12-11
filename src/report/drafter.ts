import type { Engine } from '../engine/evaluate';
import { fillText, periodAt, writeFactItems, type WrittenFact } from '../engine/facts';
import { formatChange, formatValue } from '../engine/format';
import { answerQuestion, type Answer, type AskedQuestion } from '../engine/questions';
import type { Period } from '../engine/periods';
import { standfirsts, type BlockOf, type Fact } from '../templates/schema';

/**
 * Where a report's starting text comes from. The page asks a drafter for its summary,
 * its sentences and its written sections; whatever the user then types replaces the draft.
 *
 * This version ships one drafter, which writes from the template's rules, leaves written
 * sections empty, and answers a typed question from the figure its words fit. A later one could draft those sections with an AI model. It
 * would be given `DraftInput` and nothing else: the figures the page already shows,
 * never a row of the data.
 */
export interface Drafter {
  id: string;
  /** Fills a template text for a period. Null when a number it needs is missing. */
  text(template: string, engine: Engine, period: Period): string | null;
  sentences(items: Fact[], engine: Engine, period: Period): WrittenFact[];
  /** Starting text for a section the user writes. Empty means "leave it to the user". */
  narrative(block: BlockOf<'narrative'>, input: DraftInput): string;
  /** Answers a question the user typed: which figure it is about, and the answer written from it. */
  answer(question: AskedQuestion, engine: Engine, period: Period): Answer;
}

export const ruleDrafter: Drafter = {
  id: 'rules',
  text: (template, engine, period) => fillText(template, { engine, period }),
  sentences: writeFactItems,
  narrative: () => '',
  answer: answerQuestion,
};

/** Everything a drafter may know about a report: its title, its headline figures and its sentences. */
export interface DraftInput {
  report: string;
  period: string;
  comparedWith: string;
  figures: { label: string; value: string; change: string | null }[];
  sentences: string[];
}

export function buildDraftInput(engine: Engine, period: Period): DraftInput {
  const view = engine.template.views[engine.viewKey]!;
  const scope = { engine, period };
  const previous = periodAt(scope, 'previous');
  const figures: DraftInput['figures'] = [];
  const sentences: string[] = [];

  const standfirst = standfirsts(view).map((way) => fillText(way, scope)).find((text) => text !== null) ?? null;
  if (standfirst) sentences.push(standfirst);

  for (const block of view.blocks) {
    if (block.kind === 'keyFigures') {
      for (const figure of block.figures) {
        const metric = engine.template.metrics.find((m) => m.key === figure.metric)!;
        const now = engine.value(figure.metric, period).value;
        const before =
          engine.covers(previous) && engine.comparable(figure.metric, period, previous) ? engine.value(figure.metric, previous).value : null;
        figures.push({
          label: (figure.label && fillText(figure.label, scope)) ?? metric.label,
          value: formatValue(metric, now),
          change: formatChange(metric, now, before)?.text ?? null,
        });
      }
    }
    if (block.kind === 'facts') sentences.push(...writeFactItems(block.items, engine, period).map((fact) => fact.text));
  }

  return { report: engine.template.name, period: period.label, comparedWith: previous.label, figures, sentences };
}
