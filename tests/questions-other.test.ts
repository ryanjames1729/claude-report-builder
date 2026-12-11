import { describe, expect, it } from 'vitest';
import { formatValue } from '../src/engine/format';
import { answerQuestion, askable, matchQuestion } from '../src/engine/questions';
import { checkQuestions as check, engineFor, loadTemplate as load, sample } from './support/questions';
import { illnessEngine } from './support/illness';

const budget = load('department-budget');
const retention = load('retention');
const generic = load('generic-spreadsheet');

const dated = engineFor(budget, 'monthly', sample('budget-sample.csv'));
const snapshot = engineFor(budget, 'annual', sample('budget-snapshot-sample.csv'));
const settings = { enrolled: 600, graduating: 60, target: 610 };
const kept = engineFor(retention, 'annual', sample('retention-sample.csv'), settings);
const keptBare = engineFor(retention, 'annual', sample('retention-sample.csv'));
const sheet = engineFor(generic, 'monthly', sample('generic-sample.csv'));
const ill = await illnessEngine('monthly');
const illPeriod = ill.period(Date.UTC(2026, 10, 15));

describe('questions about a department budget', () => {
  check(dated, dated.period(), [
    ['What is our budget?', 'budget'],
    ['How much have we spent?', 'spent'],
    ['How much is left?', 'remaining'],
    ['What is the remaining balance?', 'remaining'],
    ['What percent of the budget is used?', 'percentSpent'],
    ['How many lines are over budget?', 'linesOver'],
    ['Are we overspending?', 'linesOver'],
    ['How far through the period are we?', 'elapsed'],
    ['Did spending go up compared with last year?', 'spent', 'yearEarlier'],
    ['Why are we over budget?', 'linesOver', 'previous', true],
    ['What should we do about the overspend?', 'linesOver', 'previous', true],
    ['How is the weather?', null],
  ]);
});

describe('questions about a budget file with no dates', () => {
  check(snapshot, snapshot.period(), [
    ['What is the budget?', 'budget'],
    ['How much did we spend?', 'spent'],
    ['How much money is left?', 'remaining'],
    ['What share of the budget is spent?', 'percentSpent'],
    // A question that asks which or who gets the figure and a box: the app has no list to answer it with.
    ['Which lines are over budget?', 'linesOver', 'previous', true],
    ['Who is the principal?', null, 'previous', true],
  ]);
});

describe('questions about retention', () => {
  check(kept, kept.period(), [
    ['How many students are on the list?', 'onList'],
    ['How many students are expected to leave?', 'projectedLeave'],
    ['What is the attrition rate?', 'rate'],
    ['How many students are returning?', 'returning'],
    ['How many new students do we need?', 'needed'],
    ['How many have already withdrawn?', 'withdrawn'],
    ['How many are marked as leaving?', 'leaving'],
    ['How many transcripts were requested?', 'transcripts'],
    ['How many have no action recorded?', 'openNoAction'],
    ['What is our enrollment target?', 'target'],
    ['How big is the graduating class?', 'graduating'],
    ['Why are students leaving?', 'projectedLeave', 'previous', true],
    ['What should we do to keep students?', null, 'previous', true],
    ['What is the cafeteria menu?', null],
  ]);
});

describe('questions about any spreadsheet', () => {
  check(sheet, sheet.period(), [
    ['How many entries were there?', 'entries'],
    ['How many rows?', 'entries'],
    ['How many categories are in use?', 'categories'],
    ['What was the total amount?', 'amountTotal'],
    ['How much did it cost?', 'amountTotal'],
    ['What was the average amount?', 'amountAverage'],
    ['What was the typical cost per entry?', 'amountAverage'],
    ['Did the amount go up compared with last year?', 'amountTotal', 'yearEarlier'],
    ['Why did the amount go up?', 'amountTotal', 'previous', true],
    ['What should we do about the cost?', 'amountTotal', 'previous', true],
    ['Who won the game?', null, 'previous', true],
  ]);
});

describe('questions about illness tracking', () => {
  check(ill, illPeriod, [
    ['How many illnesses were reported?', 'entries'],
    ['How many students were sick this month?', 'studentEntries'],
    ['How many staff members were ill?', 'staffEntries'],
    ['How many cases involved teachers?', 'staffEntries'],
    ['How many families were notified?', 'notifiedEntries'],
    ['How many notification emails went out?', 'notifiedEntries'],
    ['What share of entries were covered by a notification?', 'notifiedShare'],
    ['How many clusters are there?', 'clusters'],
    ['Are there any outbreaks?', 'clusters'],
    ['Were there more illnesses than last month?', 'entries'],
    ['Did student illnesses go up from last month?', 'studentEntries'],
    ['Why were so many students unwell?', 'studentEntries', 'previous', true],
    ['What should we do about the clusters?', 'clusters', 'previous', true],
    ['How many school days were missed?', null],
    ['What is the cafeteria menu?', null],
  ]);
});

describe('every key figure answers to its own label', () => {
  const views: [string, ReturnType<typeof engineFor>][] = [
    ['budget monthly', dated],
    ['budget quarterly', engineFor(budget, 'quarterly', sample('budget-sample.csv'))],
    ['budget annual (dated)', engineFor(budget, 'annual', sample('budget-sample.csv'))],
    ['budget annual (no dates)', snapshot],
    ['retention annual', kept],
    ['generic monthly', sheet],
    ['generic quarterly', engineFor(generic, 'quarterly', sample('generic-sample.csv'))],
    ['generic annual', engineFor(generic, 'annual', sample('generic-sample.csv'))],
    ['illness monthly', ill],
  ];
  for (const [name, engine] of views) {
    it(`${name}`, () => {
      const period = engine.period();
      const figures = askable(engine, period);
      const keyCount = engine.template.views[engine.viewKey]!.blocks
        .flatMap((b) => (b.kind === 'keyFigures' ? b.figures : []))
        .filter((f) => figures.some((a) => a.key === f.metric)).length;
      expect(keyCount).toBeGreaterThan(0);
      for (const figure of figures.slice(0, keyCount)) {
        expect(matchQuestion(`What was ${figure.label.toLowerCase()}?`, figures).metric, figure.label).toBe(figure.key);
      }
    });
  }
});

describe('answers', () => {
  it('say what a retention figure waits on when nothing is typed in', () => {
    const { text } = answerQuestion({ text: 'What is the attrition rate?' }, keptBare, keptBare.period());
    expect(text).toContain('no figure yet. It needs');
    expect(text).toContain('Students enrolled this year');
  });

  it('give a retention figure with no earlier period to compare with', () => {
    const { text } = answerQuestion({ text: 'How many students are on the list?' }, kept, kept.period());
    const metric = retention.metrics.find((m) => m.key === 'onList')!;
    const value = kept.value('onList', kept.period()).value!;
    expect(text.startsWith(`Students on the watch list: ${formatValue(metric, value)}`)).toBe(true);
    expect(text.endsWith('so there is no earlier period to compare with.')).toBe(true);
  });

  it('quote the budget figure as the tile does', () => {
    const period = dated.period();
    const { text, label } = answerQuestion({ text: 'How much have we spent?' }, dated, period);
    const metric = budget.metrics.find((m) => m.key === 'spent')!;
    const value = dated.value('spent', period).value!;
    expect(label).toBe('Spent');
    expect(text).toContain(`Spent in ${period.label}: ${formatValue(metric, value)}`);
  });
});
