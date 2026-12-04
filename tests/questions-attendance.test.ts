import { describe, expect, it } from 'vitest';
import { answerQuestion, askable, matchQuestion } from '../src/engine/questions';
import { checkQuestions, engineFor, loadTemplate, sample } from './support/questions';

const division = loadTemplate('division-attendance');
const summary = loadTemplate('attendance-summary');
const divisionMonthly = engineFor(division, 'monthly', sample('attendance-absences-sample.csv'));
const summaryEngine = engineFor(summary, 'monthly', sample('attendance-summary-sample.csv'));

describe('questions about the division attendance report', () => {
  checkQuestions(divisionMonthly, divisionMonthly.period(), [
    ['What was the attendance rate?', 'attendanceRate'],
    ['How was attendance this month?', 'attendanceRate'],
    ['Did absences go up from last month?', 'absentDays'],
    ['How many days were missed?', 'absentDays'],
    ['How many days absent compared with last year?', 'absentDays', 'yearEarlier'],
    ['Why did absences rise?', 'absentDays', 'previous', true],
    ['How many unexcused absences were there?', 'unexcusedDays'],
    ['How many students were tardy?', 'tardyDays'],
    ['Were there more late arrivals than last year?', 'tardyDays', 'yearEarlier'],
    ['How many students were absent?', 'studentsAbsent'],
    ['How many students are chronically absent?', 'chronicStudents'],
    ['Did chronic absenteeism improve?', 'chronicStudents'],
    ['How many classes were missed?', 'classesMissed'],
    ['How many school days were there?', 'schoolDays'],
    ['What is the weather like today?', null],
    ['Tell me about the cafeteria menu', null],
  ]);
});

describe('questions about the attendance summary report', () => {
  checkQuestions(summaryEngine, summaryEngine.period(), [
    ['What is the attendance rate?', 'dailyRate'],
    ['How was attendance?', 'dailyRate'],
    ['How many absences were there?', 'absentTotal'],
    ['How many days were missed?', 'absentTotal'],
    ['How many unexcused absences?', 'unexcusedTotal'],
    ['How many excused absences?', 'excusedTotal'],
    ['How many students were tardy?', 'tardyTotal'],
    ['How many students had perfect attendance?', 'noAbsence'],
    ['How many students are chronically absent?', 'chronicStudents'],
    ['How many classes were missed?', 'classesMissed'],
    ['What is the weather like today?', null],
  ]);
});

describe('every key figure answers to its own label', () => {
  for (const [name, template] of [['division', division], ['summary', summary]] as const) {
    for (const viewKey of Object.keys(template.views) as (keyof typeof template.views)[]) {
      it(`${name}, ${viewKey} view`, () => {
        const engine = engineFor(template, viewKey, sample(name === 'division' ? 'attendance-absences-sample.csv' : 'attendance-summary-sample.csv'));
        const period = engine.period();
        const figures = askable(engine, period);
        const view = template.views[viewKey];
        const keys: string[] = [];
        for (const block of view?.blocks ?? []) if (block.kind === 'keyFigures') for (const f of block.figures) keys.push(f.metric);
        const shown = figures.filter((f) => keys.includes(f.key));
        expect(shown.length).toBeGreaterThan(0);
        for (const figure of shown) {
          expect(matchQuestion(`What was ${figure.label.toLowerCase()}?`, figures).metric, figure.label).toBe(figure.key);
        }
      });
    }
  }
});

describe('answers', () => {
  it('says a file with no dates has no earlier period', () => {
    const period = summaryEngine.period();
    const answer = answerQuestion({ text: 'How many absences were there?' }, summaryEngine, period);
    expect(answer.metric).toBe('absentTotal');
    expect(answer.text.startsWith('Days absent')).toBe(true);
    expect(answer.text.endsWith('This file has no dates, so there is no earlier period to compare with.')).toBe(true);
  });

  it('gives no attendance rate until enrolment is typed', () => {
    const answer = answerQuestion({ text: 'What was the attendance rate?' }, divisionMonthly, divisionMonthly.period());
    expect(answer.text).toContain('no figure yet. It needs “Students enrolled in each division” typed in');
  });
});
