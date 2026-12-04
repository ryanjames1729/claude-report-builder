import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine, type Engine } from '../src/engine/evaluate';
import { formatChange, formatValue } from '../src/engine/format';
import { periodOf, shiftPeriod, yearEarlier, type Period } from '../src/engine/periods';
import { answerQuestion, askable, matchQuestion, writeAnswer } from '../src/engine/questions';
import { phraseKey, stem, words } from '../src/engine/words';
import { ruleDrafter } from '../src/report/drafter';
import { validateTemplate, type Template, type ViewKey } from '../src/templates/schema';

const raw = (id: string) => JSON.parse(readFileSync(new URL(`../templates/${id}.json`, import.meta.url), 'utf8'));
function load(id: string): Template {
  const loaded = validateTemplate(raw(id));
  if (!loaded.ok) throw new Error(loaded.problems.join('; '));
  return loaded.template;
}
function engineFor(template: Template, viewKey: ViewKey, csv: string, settings?: Record<string, unknown>): Engine {
  const table = parseCsvText(csv);
  const data = applyMapping(template.fields, autoMatch(template.fields, table.columns), table);
  return createEngine({ template, viewKey, data, settings, loadedAt: Date.UTC(2026, 11, 1) });
}
const sample = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');

const attendance = load('daily-attendance');
const tickets = load('it-tickets');
const daily = engineFor(attendance, 'monthly', sample('attendance-daily-sample.csv'));
const desk = engineFor(tickets, 'monthly', sample('tickets-sample-next.csv'));
const deskQuarterly = engineFor(tickets, 'quarterly', sample('tickets-sample-next.csv'));

/** What a question must come to: the figure, and optionally the earlier period and whether it is one to write. */
type Expected = [question: string, metric: string | null, compare?: 'previous' | 'yearEarlier', write?: boolean];

function check(engine: Engine, period: Period, table: Expected[]) {
  const figures = askable(engine, period);
  for (const [question, metric, compare = 'previous', write = false] of table) {
    it(`“${question}” → ${metric ?? 'no figure'}`, () => {
      expect(matchQuestion(question, figures)).toEqual({ metric, compare, write });
    });
  }
}

describe('reading the words of a question', () => {
  it('cuts the forms of a word back to the same stem', () => {
    for (const group of [
      ['absences', 'absence', 'absent'],
      ['attendance', 'attended', 'attending', 'attend'],
      ['students', 'student'],
      ['tardy', 'tardies', 'tardiness'],
      ['late', 'lateness'],
      ['resolved', 'resolve', 'resolving'],
      ['closed', 'close', 'closing'],
      ['opened', 'open', 'opening'],
      ['reply', 'replies', 'replied'],
      ['logged', 'log'],
      ['missed', 'missing', 'miss'],
    ]) {
      expect(new Set(group.map(stem)).size, group.join(', ')).toBe(1);
    }
    // A short word is not cut to nothing, and unrelated words stay apart.
    expect(stem('spent')).toBe('spent');
    expect(stem('excused')).not.toBe(stem('unexcused'));
  });

  it('leaves out small words, period names and words for moving, and keeps the ones that change a figure', () => {
    expect(words('Did absences go up from last month?').map((w) => w.text)).toEqual(['absences']);
    expect(words('How many students had no absences this year?').map((w) => w.text)).toEqual(['students', 'no', 'absences']);
    expect(words("What was the school's on-time rate?").map((w) => w.text)).toEqual(['school', 'on', 'time', 'rate']);
    expect(phraseKey('per month')).toBe('');
    expect(phraseKey('Tickets opened')).not.toBe(phraseKey('open tickets'));
  });
});

describe('the figures a question can be answered from', () => {
  it('are the key figures of the view, under the names on their tiles, then metrics with words of their own', () => {
    const period = daily.period();
    expect(askable(daily, period).map((f) => f.key)).toEqual([
      'attendanceRate',
      'absentDays',
      'lateDays',
      'noAbsence',
      'chronicStudents',
      'unexcusedDays',
      'excusedDays',
      'students',
      'studentsAbsent',
      'schoolDays',
    ]);
    const figures = askable(desk, desk.period());
    expect(figures.slice(0, 6).map((f) => f.label)).toEqual([
      'Tickets opened',
      'Tickets resolved',
      'Open at month end',
      'First reply within 4 hours',
      'Resolved within 24 hours',
      'Median hours to resolve',
    ]);
    // A helper metric nobody gave words to is not offered.
    expect(figures.some((f) => f.key === 'requestsOpened' || f.key === 'openNow')).toBe(false);
  });

  it('leave out a figure that needs a column the file did not bring', () => {
    const csv = ['Ticket ID,Subject,Created,Closed,Status', 'T-1,Printer,2026-11-02 09:00,2026-11-02 12:00,Closed'].join('\n');
    const engine = engineFor(tickets, 'quarterly', csv);
    const keys = askable(engine, engine.period()).map((f) => f.key);
    for (const key of keys) expect(engine.hasMetric(key), key).toBe(true);
    expect(keys).toContain('opened');
  });
});

describe('Daily Attendance questions', () => {
  check(daily, daily.period(), [
    ['Did absences go up from last month?', 'absentDays'],
    ['How many days were students absent?', 'absentDays'],
    ['How many days of school did students miss?', 'absentDays'],
    ['Are more students missing school than a year ago?', 'studentsAbsent', 'yearEarlier'],
    ['Is absenteeism worse than last year?', 'absentDays', 'yearEarlier'],
    ['What was the attendance rate?', 'attendanceRate'],
    ['Has attendance improved since last month?', 'attendanceRate'],
    ['Why did attendance fall?', 'attendanceRate', 'previous', true],
    ['How does attendance compare year over year?', 'attendanceRate', 'yearEarlier'],
    ['Are more students arriving late?', 'lateDays'],
    ['Did tardies go down?', 'lateDays'],
    ['How many unexcused absences were there?', 'unexcusedDays'],
    ['Were there more excused absences than last month?', 'excusedDays'],
    ['How many students had perfect attendance?', 'noAbsence'],
    ['How many students had no absences?', 'noAbsence'],
    ['How many students are chronically absent?', 'chronicStudents'],
    ['What should we do about chronic absenteeism?', 'chronicStudents', 'previous', true],
    ['How many students were absent at least once?', 'studentsAbsent'],
    ['How many students are enrolled?', 'students'],
    ['How many school days were there?', 'schoolDays'],
    ['Is the cafeteria popular?', null],
    ['What happens next?', null, 'previous', true],
    ['', null],
  ]);
});

describe('IT Tickets questions, monthly', () => {
  check(desk, desk.period(), [
    ['How many tickets were opened?', 'opened'],
    ['Did ticket volume go up from last month?', 'opened'],
    ['How many tickets did we get compared with last year?', 'opened', 'yearEarlier'],
    ['How many tickets were resolved?', 'resolved'],
    ['Did we close more tickets than last month?', 'resolved'],
    ['How many tickets are still open?', 'openAtEnd'],
    ['Is the backlog growing?', 'openAtEnd'],
    ['Are we replying to people fast enough?', 'firstReplyOnTarget'],
    ['Did we hit our first reply target?', 'firstReplyOnTarget'],
    ['What is our response time?', 'medianFirstReplyHours'],
    ['Are tickets being resolved on time?', 'resolvedOnTarget'],
    ['Why did resolve times slip?', 'medianHoursToResolve', 'previous', true],
    ['How long does it take to close a ticket?', 'medianHoursToResolve'],
    ['How can we shorten the time to resolve?', 'medianHoursToResolve', 'previous', true],
    ['How much does the service desk close?', 'closedByPartner'],
    ['Did we hit our target?', null],
    ['How is morale on the team?', null],
  ]);
});

describe('IT Tickets questions, quarterly', () => {
  // The quarterly page shows tickets per month, so that is what a question about tickets gets.
  check(deskQuarterly, deskQuarterly.period(), [
    ['Did ticket volume go up from last quarter?', 'openedPerMonth'],
    ['How many tickets were opened?', 'openedPerMonth'],
    ['How many tickets did the service desk close?', 'closedByPartner'],
  ]);

  it('reads the name on the tile, which holds a word the user typed in a setting', () => {
    const engine = engineFor(tickets, 'quarterly', sample('tickets-sample-next.csv'), { partnerTeam: 'Northwind' });
    const figures = askable(engine, engine.period());
    expect(figures.find((f) => f.key === 'closedByPartner')?.label).toBe('Closed by Northwind');
    expect(matchQuestion('How much did Northwind close?', figures).metric).toBe('closedByPartner');
  });
});

const month = (year: number, monthNumber: number) => periodOf('month', Date.UTC(year, monthNumber - 1, 10));

describe('an answer written from the numbers', () => {
  const october = month(2026, 10);
  const september = shiftPeriod(october, -1);

  it('gives the figure for the period, the one before, the direction and the change', () => {
    const answer = answerQuestion({ text: 'Did absences go up from last month?' }, daily, october);
    expect(answer).toMatchObject({ metric: 'absentDays', label: 'Days absent', chosen: false, compare: 'previous', write: false });
    expect(answer.text).toBe('Days absent in October 2026: 184, up from 168 in September 2026 (+16).');
    // The same numbers the tile shows.
    expect(daily.value('absentDays', october).value).toBe(184);
    expect(daily.value('absentDays', september).value).toBe(168);
  });

  it('agrees with the tiles for every figure, in every view and period of both reports', () => {
    for (const [template, file] of [
      [attendance, 'attendance-daily-sample.csv'],
      [tickets, 'tickets-sample-next.csv'],
    ] as const) {
      for (const view of ['monthly', 'quarterly', 'annual'] as const) {
        const engine = engineFor(template, view, sample(file));
        for (let period = engine.period(), i = 0; i < 6 && engine.covers(period); period = shiftPeriod(period, -1), i++) {
          const before = shiftPeriod(period, -1);
          for (const figure of askable(engine, period)) {
            const metric = template.metrics.find((m) => m.key === figure.key)!;
            const text = writeAnswer(figure, 'previous', engine, period);
            const where = `${template.name} ${view} ${period.label} ${figure.key}: ${text}`;
            const now = engine.value(figure.key, period).value;
            expect(text, where).toMatch(/\.$/);
            expect(text, where).not.toMatch(/null|undefined|NaN/);
            if (now === null) {
              expect(text, where).toMatch(/: no figure/);
              continue;
            }
            expect(text.startsWith(`${figure.label} in ${period.label}: ${formatValue(metric, now)}`), where).toBe(true);
            const fair = engine.covers(before, figure.key) && engine.comparable(figure.key, period, before);
            const change = fair ? formatChange(metric, now, engine.value(figure.key, before).value) : null;
            // A direction is given exactly when the tile would give one.
            expect(/, (up|down) from |, the same as in /.test(text), where).toBe(change !== null);
            if (change && change.direction !== 'same') expect(text, where).toContain(`${change.direction} from ${formatValue(metric, engine.value(figure.key, before).value)} in ${before.label} (${change.text}).`);
          }
        }
      }
    }
  });

  it('says so when a figure has not moved', () => {
    const may = month(2026, 5);
    expect(answerQuestion({ text: 'What is our response time?' }, desk, may).text).toBe('Median hours to first reply in May 2026: 4.3, the same as in April 2026.');
  });

  it('compares with the same period a year earlier when the question says last year', () => {
    // Every day from 1 July 2025 to 13 November 2026, one student, absent on the 5th of each month.
    const rows = ['Student SIS ID,Date,Daily Attendance Code'];
    for (let day = Date.UTC(2025, 6, 1); day <= Date.UTC(2026, 10, 13); day += 86_400_000) {
      const d = new Date(day);
      const absent = d.getUTCDate() === 5 || (d.getUTCFullYear() === 2026 && d.getUTCMonth() === 9 && d.getUTCDate() === 6);
      rows.push(`101,${d.toISOString().slice(0, 10)},${absent ? 'Absent' : 'Present'}`);
    }
    const monthly = engineFor(attendance, 'monthly', rows.join('\n'));
    const october2026 = month(2026, 10);
    expect(answerQuestion({ text: 'Is absenteeism worse than last year?' }, monthly, october2026).text).toBe(
      'Days absent in October 2026: 2, up from 1 in October 2025 (+1).',
    );
    expect(yearEarlier(october2026).label).toBe('October 2025');
    expect(answerQuestion({ text: 'Did absences go up?' }, monthly, october2026).text).toBe('Days absent in October 2026: 2, up from 1 in September 2026 (+1).');

    // The first month of the file has nothing before it.
    expect(answerQuestion({ text: 'Did absences go up?' }, monthly, month(2025, 7)).text).toBe(
      'Days absent in July 2025: 1. The data does not reach June 2025, so there is no earlier figure to compare with.',
    );

    // A year so far is not called down on a whole year. A rate is still compared.
    const annual = engineFor(attendance, 'annual', rows.join('\n'));
    const thisYear = annual.period();
    expect(thisYear.label).toBe('2026–27');
    expect(annual.comparable('absentDays', thisYear, shiftPeriod(thisYear, -1))).toBe(false);
    expect(answerQuestion({ text: 'Did absences go up from last year?' }, annual, thisYear).text).toBe(
      'Days absent in 2026–27: 6. That is a total for part of 2026–27 only, so it is not compared with 2025–26.',
    );
    expect(answerQuestion({ text: 'Did attendance improve?' }, annual, thisYear).text).toMatch(
      /^Attendance rate in 2026–27: 95\.6%, (up|down) from 96\.7% in 2025–26 \((\+|−)\d\.\d pts\)\.$/,
    );
  });

  it('does not set a whole month against one the file only partly covers', () => {
    // The sample starts partway through August.
    expect(answerQuestion({ text: 'Did absences go up?' }, daily, month(2026, 9)).text).toBe(
      'Days absent in September 2026: 168. The data covers only part of August 2026, so the two totals are not compared.',
    );
    expect(answerQuestion({ text: 'Did absences go up?' }, daily, month(2026, 8)).text).toBe(
      'Days absent in August 2026: 112. The data does not reach July 2026, so there is no earlier figure to compare with.',
    );
  });

  it('says a file with no dates has no earlier period', () => {
    const summary = load('attendance-summary');
    const engine = engineFor(summary, 'monthly', sample('attendance-summary-sample.csv'));
    expect(engine.undated).toBe(true);
    const answer = answerQuestion({ text: 'What was the daily attendance rate?' }, engine, engine.period());
    expect(answer.metric).toBe('dailyRate');
    const rate = formatValue(summary.metrics.find((m) => m.key === 'dailyRate')!, engine.value('dailyRate', engine.period()).value);
    expect(answer.text).toBe(`Daily attendance rate: ${rate}. This file has no dates, so there is no earlier period to compare with.`);
  });

  it('says which typed-in number a figure is waiting for, and answers once it is typed', () => {
    const division = load('division-attendance');
    const csv = sample('attendance-absences-sample.csv');
    const waiting = engineFor(division, 'monthly', csv);
    const october2026 = month(2026, 10);
    expect(answerQuestion({ text: 'What was the attendance rate?' }, waiting, october2026).text).toBe(
      'Attendance rate in October 2026: no figure yet. It needs “Students enrolled in each division” typed in under Change targets and rules.',
    );
    const typed = engineFor(division, 'monthly', csv, {
      enrollment: [
        { label: 'Upper School', value: 200 },
        { label: 'Middle School', value: 150 },
        { label: 'Lower School', value: 250 },
      ],
    });
    expect(answerQuestion({ text: 'What was the attendance rate?' }, typed, october2026).text).toMatch(/^Attendance rate in October 2026: \d\d\.\d%/);
  });

  it('says so when there was nothing to measure', () => {
    const csv = [
      'Ticket ID,Subject,Created,Closed,Status',
      'T-1,Printer,2026-11-02 09:00,2026-11-02 12:00,Closed',
      'T-2,Laptop,2026-12-03 09:00,,Open',
      'T-3,Projector,2026-12-30 09:00,,Open',
    ].join('\n');
    const engine = engineFor(tickets, 'monthly', csv);
    expect(answerQuestion({ text: 'How long does it take to close a ticket?' }, engine, month(2026, 12)).text).toBe(
      'Median hours to resolve in December 2026: no figure. There was nothing to measure in this period.',
    );
  });
});

describe('the figure behind an answer', () => {
  const october = month(2026, 10);

  it("is the user's choice when they have made one", () => {
    const answer = answerQuestion({ text: 'Did absences go up?', metric: 'lateDays' }, daily, october);
    expect(answer).toMatchObject({ metric: 'lateDays', label: 'Days late', chosen: true });
    expect(answer.text).toMatch(/^Days late in October 2026: /);
  });

  it('goes back to the words of the question when the chosen figure is no longer in the report', () => {
    const answer = answerQuestion({ text: 'Did absences go up?', metric: 'removedSince' }, daily, october);
    expect(answer).toMatchObject({ metric: 'absentDays', chosen: false });
  });

  it('is nothing when the user chose to write the answer, or when no figure fits', () => {
    expect(answerQuestion({ text: 'Did absences go up?', metric: null }, daily, october)).toMatchObject({ metric: null, label: null, chosen: true, text: '' });
    expect(answerQuestion({ text: 'Is the cafeteria popular?' }, daily, october)).toEqual({
      metric: null,
      label: null,
      chosen: false,
      compare: 'previous',
      write: false,
      text: '',
    });
  });

  it('a why question still gets its figures, and is marked as one to write', () => {
    const answer = answerQuestion({ text: 'Why did attendance fall?' }, daily, october);
    expect(answer).toMatchObject({ metric: 'attendanceRate', write: true });
    expect(answer.text).toBe('Attendance rate in October 2026: 96.3%, down from 96.7% in September 2026 (−0.4 pts).');
  });

  it('comes through the drafter, so another drafter could answer another way', () => {
    const question = { text: 'How many tickets were opened?' };
    expect(ruleDrafter.answer(question, desk, desk.period())).toEqual(answerQuestion(question, desk, desk.period()));
  });
});

describe('the words a template lists for its figures', () => {
  const withAsks = (asks: Record<string, string[]>) => {
    const copy = raw('daily-attendance');
    for (const metric of copy.metrics) if (metric.key in asks) metric.asks = asks[metric.key];
    return validateTemplate(copy);
  };

  it('may not put one wording under two figures', () => {
    const result = withAsks({ lateDays: ['late', 'Absences'] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems).toEqual(['metrics.lateDays.asks: "Absences" is already listed under "absentDays"']);
  });

  it('may not be only small words, or the name of another figure', () => {
    const small = withAsks({ lateDays: ['per month'] });
    expect(!small.ok && small.problems[0]).toMatch(/metrics\.lateDays\.asks: "per month" has only small words/);
    const named = withAsks({ lateDays: ['the attendance rate'] });
    expect(!named.ok && named.problems[0]).toBe('metrics.lateDays.asks: one of its wordings is the name of "attendanceRate" (Attendance rate)');
  });

  it('need not be there at all: a template with none is still answered from the names of its key figures', () => {
    const generic = load('generic-spreadsheet');
    expect(generic.metrics.every((m) => m.asks === undefined)).toBe(true);
    const engine = engineFor(generic, 'monthly', sample('generic-sample.csv'));
    const figures = askable(engine, engine.period());
    expect(figures.length).toBeGreaterThan(0);
    expect(matchQuestion(`What was ${figures[0].label.toLowerCase()}?`, figures).metric).toBe(figures[0].key);
  });
});
