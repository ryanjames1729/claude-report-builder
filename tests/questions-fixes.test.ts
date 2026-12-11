import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { BackupError, parseBackup } from '../src/data/backup';
import { answerQuestion, askable, matchQuestion } from '../src/engine/questions';
import { shiftPeriod } from '../src/engine/periods';
import type { ViewKey } from '../src/templates/schema';
import { checkQuestions as check, engineFor, loadTemplate as load, sample } from './support/questions';

/**
 * One block for each fault the review of the questions feature found. Each question here
 * was matched to the wrong figure, or answered with a figure that means nothing, before the fix.
 */

const budget = load('department-budget');
const tickets = load('it-tickets');
const retention = load('retention');
const division = load('division-attendance');
const attendance = load('daily-attendance');
const generic = load('generic-spreadsheet');

const ledger = engineFor(budget, 'annual', sample('budget-sample.csv'));
const desk = engineFor(tickets, 'monthly', sample('tickets-sample-next.csv'));
const list = engineFor(retention, 'annual', sample('retention-sample.csv'), { enrolled: 600, graduating: 60, target: 610 });
const absences = engineFor(division, 'monthly', sample('attendance-absences-sample.csv'));
const daily = engineFor(attendance, 'monthly', sample('attendance-daily-sample.csv'));
const sheet = engineFor(generic, 'monthly', sample('generic-sample.csv'));

describe('a helper figure that means nothing for the whole school is not offered', () => {
  check(absences, absences.period(), [['What is the absence rate?', null]]);

  it('no figure a question can be answered from is a share outside 0 to 100%, in any report', () => {
    const typed = {
      enrollment: [
        { label: 'Upper School', value: 200 },
        { label: 'Middle School', value: 150 },
        { label: 'Lower School', value: 250 },
      ],
    };
    const runs: [string, string, Record<string, unknown>?][] = [
      ['daily-attendance', 'attendance-daily-sample.csv'],
      ['division-attendance', 'attendance-absences-sample.csv', typed],
      ['attendance-summary', 'attendance-summary-sample.csv'],
      ['retention', 'retention-sample.csv', { enrolled: 600, graduating: 60, target: 610 }],
      ['department-budget', 'budget-sample.csv'],
      ['it-tickets', 'tickets-sample-next.csv'],
      ['generic-spreadsheet', 'generic-sample.csv'],
    ];
    for (const [id, file, settings] of runs) {
      const template = load(id);
      for (const view of Object.keys(template.views) as ViewKey[]) {
        const engine = engineFor(template, view, sample(file), settings);
        for (let period = engine.period(), i = 0; i < 4 && engine.covers(period); period = shiftPeriod(period, -1), i++) {
          for (const figure of askable(engine, period)) {
            const metric = template.metrics.find((m) => m.key === figure.key)!;
            const value = engine.value(figure.key, period).value;
            // "Percent spent" may pass 100%; nothing else that is a share may.
            if (metric.format !== 'percent' || value === null || figure.key === 'percentSpent') continue;
            expect(value, `${id} ${view} ${period.label} ${figure.key}`).toBeGreaterThanOrEqual(0);
            expect(value, `${id} ${view} ${period.label} ${figure.key}`).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });
});

describe('a word that names one figure wins over a word several figures share', () => {
  check(ledger, ledger.period(), [
    ['How much of the budget is left?', 'remaining'],
    ['What is the budget balance?', 'remaining'],
    ['How much have we spent of the budget?', 'spent'],
    ['What is the budget?', 'budget'],
  ]);
  check(desk, desk.period(), [
    ['How many tickets are still unresolved?', 'openAtEnd'],
    ['What is the median time to first reply?', 'medianFirstReplyHours'],
    ['Are tickets closed on time?', 'resolvedOnTarget'],
    ['How quickly do we resolve tickets?', 'medianHoursToResolve'],
    ['What is the median time to resolve?', 'medianHoursToResolve'],
    ['How many tickets were resolved?', 'resolved'],
  ]);
});

describe('a question with "no" or "not" in it is not answered from the opposite figure', () => {
  check(list, list.period(), [
    ['How many students have no follow up?', null],
    ['How many students might not come back?', null],
    ['How many have no action recorded?', 'openNoAction'],
    // The report has an attrition rate, which is the other side of the coin.
    ['What is our retention rate?', null],
    ['What is the attrition rate?', 'rate'],
  ]);
  check(daily, daily.period(), [
    ['How many students had no absences?', 'noAbsence'],
    ['How many students were never absent?', 'noAbsence'],
    ["Why didn't attendance improve?", null, 'previous', true],
    // "or not" is a way of asking, not a question about students with no absence.
    ['Did absences go up or not?', 'absentDays'],
  ]);
});

describe('a question one figure cannot answer is one for the user to write', () => {
  check(absences, absences.period(), [
    ['Which grade had the most absences?', 'absentDays', 'previous', true],
    ['Who was absent the most?', 'absentDays', 'previous', true],
    ['What was the highest number of absences?', 'absentDays', 'previous', true],
  ]);
  check(desk, desk.period(), [
    ['How many tickets per technician?', 'opened', 'previous', true],
    ['Which topic had the most tickets?', 'opened', 'previous', true],
  ]);
  check(sheet, sheet.period(), [['What is the biggest amount?', 'amountTotal', 'previous', true]]);
  // "At least" and "per month" are not questions about a group.
  check(daily, daily.period(), [
    ['How many students were absent at least once?', 'studentsAbsent'],
    ['How many days absent per month?', 'absentDays'],
  ]);

  it('still gets its figure as a starting point, like a why question', () => {
    const answer = answerQuestion({ text: 'Which grade had the most absences?' }, absences, absences.period());
    expect(answer).toMatchObject({ metric: 'absentDays', write: true });
    expect(answer.text).toMatch(/^Days absent in /);
  });
});

describe('a backup with damaged questions is refused, not left to break the report', () => {
  const backup = (questions: unknown) =>
    JSON.stringify({
      format: 'report-builder-backup',
      version: 1,
      exportedAt: 0,
      datasets: [],
      reports: [{ id: 'a|b', templateId: 'a', datasetName: 'b', settings: {}, views: {}, updatedAt: 0, questions }],
    });

  it('takes well-formed questions', () => {
    const good = [{ id: 'q1', text: 'Did absences go up?' }, { id: 'q2', text: 'Why?', metric: null }, { id: 'q3', text: 'Late?', metric: 'lateDays' }];
    expect(parseBackup(backup(good)).reports[0].questions).toEqual(good);
    expect(parseBackup(backup(undefined)).reports[0].questions).toBeUndefined();
  });

  it('refuses a question whose text is not text, and more questions than a report holds', () => {
    expect(() => parseBackup(backup([{ id: 'q1', text: 5 }]))).toThrow(BackupError);
    expect(() => parseBackup(backup('none'))).toThrow(BackupError);
    expect(() => parseBackup(backup(Array.from({ length: 9 }, (_, i) => ({ id: `q${i + 1}`, text: 'Why?' }))))).toThrow(BackupError);
  });

  it('a question with no words does not break the matcher', () => {
    expect(matchQuestion('?!', askable(daily, daily.period())).metric).toBeNull();
  });
});
