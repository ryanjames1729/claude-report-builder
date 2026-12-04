import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { templateKeyField, wouldReplace } from '../src/data/datasets';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { hasKeyFields, joinKeyFields, keyFieldsOf, mergeRows, type RowSet } from '../src/data/merge';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { fillText, writeFactItems } from '../src/engine/facts';
import { periodOf, shiftPeriod } from '../src/engine/periods';
import { buildDraftInput } from '../src/report/drafter';
import { standfirsts, validateTemplate, type Template } from '../src/templates/schema';

/** Tests for what the review found. Each block names the fault it guards against. */

function template(name: string): Template {
  const result = validateTemplate(JSON.parse(readFileSync(new URL(`../templates/${name}.json`, import.meta.url), 'utf8')));
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.template;
}
const sample = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');
function read(t: Template, csv: string) {
  const table = parseCsvText(csv);
  const mapping = autoMatch(t.fields, table.columns);
  return { mapping, data: applyMapping(t.fields, mapping, table) };
}

const daily = template('daily-attendance');
const summary = template('attendance-summary');
const retention = template('retention');
const generic = template('generic-spreadsheet');
const tickets = template('it-tickets');

describe('a name column is never taken unless the user asks for it', () => {
  it('leaves a column called exactly what the field is called', () => {
    for (const header of ['Student', 'Student Name', "Student's name", 'student']) {
      expect(autoMatch(daily.fields, ['Student SIS ID', header, 'Date', 'Daily Attendance Code']).student, header).toBeNull();
      expect(autoMatch(summary.fields, [header, 'Present Days']).student, header).toBeNull();
    }
  });

  it('still matches every other column of the same file', () => {
    const mapping = autoMatch(daily.fields, ['Student', 'Student ID', 'Date', 'Attendance Code']);
    expect([mapping.studentId, mapping.date, mapping.code]).toEqual([1, 2, 3]);
  });
});

describe('a later export adds to saved daily attendance instead of replacing it', () => {
  it('tells rows apart by student and day together', () => {
    expect(keyFieldsOf(templateKeyField(daily)).sort()).toEqual(['date', 'studentId']);
    expect(templateKeyField(summary)).toBeNull();
    expect(templateKeyField(retention)).toBeNull();
    expect(templateKeyField(tickets)).toBe('ticketId');
  });

  it('joins and splits a key of several fields', () => {
    expect(joinKeyFields([])).toBeNull();
    expect(joinKeyFields(['a', 'b'])).toBe('a+b');
    expect(keyFieldsOf('a+b')).toEqual(['a', 'b']);
    expect(keyFieldsOf(null)).toEqual([]);
    expect(hasKeyFields(['a', 'b', 'c'], 'a+b')).toBe(true);
    expect(hasKeyFields(['a', 'c'], 'a+b')).toBe(false);
    expect(hasKeyFields(['a'], null)).toBe(false);
  });

  it('adds new days, updates a corrected day and leaves the rest', () => {
    const keys = ['studentId', 'date', 'code'];
    const october: RowSet = { fieldKeys: keys, rows: [['101', 1, 'Present'], ['102', 1, 'Absent'], ['101', 2, 'Present']] };
    // The next export overlaps: one day is corrected, one is the same, two are new.
    const november: RowSet = { fieldKeys: keys, rows: [['102', 1, 'Excused Absent'], ['101', 2, 'Present'], ['101', 3, 'Late'], ['102', 3, 'Present']] };
    const result = mergeRows(october, november, 'studentId+date');
    expect(result.summary).toMatchObject({ mode: 'merged', added: 2, updated: 1, unchanged: 1, before: 3, after: 5 });
    expect(result.rows).toEqual([['101', 1, 'Present'], ['102', 1, 'Excused Absent'], ['101', 2, 'Present'], ['101', 3, 'Late'], ['102', 3, 'Present']]);
  });

  it('skips a row missing either part of the key, and does not confuse 1|23 with 12|3', () => {
    const result = mergeRows(null, { fieldKeys: ['studentId', 'date'], rows: [['1', '23'], ['12', '3'], [null, '3'], ['12', null]] }, 'studentId+date');
    expect(result.rows).toEqual([['1', '23'], ['12', '3']]);
    expect(result.summary).toMatchObject({ added: 2, skipped: 2 });
  });

  it('merges the sample file into itself without adding a row', () => {
    const { data } = read(daily, sample('attendance-daily-sample.csv'));
    const key = templateKeyField(daily);
    const result = mergeRows(data, data, key);
    expect(result.summary).toMatchObject({ mode: 'merged', added: 0, updated: 0, after: data.rows.length });
  });

  it('warns of a replacement only when rows cannot be matched', () => {
    const saved = { keyField: templateKeyField(daily), fieldKeys: ['date', 'code', 'studentId'] };
    expect(wouldReplace(daily, saved, ['date', 'code', 'studentId'])).toBe(false);
    expect(wouldReplace(daily, saved, ['date', 'code'])).toBe(true);
    // Data saved before the report type had a key takes the key it has now.
    expect(wouldReplace(daily, { keyField: null, fieldKeys: ['date', 'code', 'studentId'] }, ['date', 'code', 'studentId'])).toBe(false);
    // A summary has nothing to tell one row from another: a new file takes the old one's place.
    expect(wouldReplace(summary, { keyField: null, fieldKeys: ['presentDays'] }, ['presentDays'])).toBe(true);
  });
});

describe('a chance of leaving written as a percent', () => {
  const HEADER = 'Grade,Division,Projected Attrition,Status';
  const attrition = (lines: string[]) => {
    const { data } = read(retention, [HEADER, ...lines].join('\n'));
    const at = data.fieldKeys.indexOf('attrition');
    return { values: data.rows.map((row) => row[at]), issue: data.issues.attrition };
  };

  it('reads 50% as a half', () => {
    expect(attrition(['9,Upper,50%,Open', '9,Upper,100%,Open', '9,Upper,0%,Open']).values).toEqual([0.5, 1, 0]);
  });

  it('reads a column of whole numbers as percents, and a column of shares as it is', () => {
    expect(attrition(['9,Upper,50,Open', '9,Upper,25,Open', '9,Upper,1,Open']).values).toEqual([0.5, 0.25, 0.01]);
    expect(attrition(['9,Upper,0.5,Open', '9,Upper,1,Open']).values).toEqual([0.5, 1]);
  });

  it('leaves blank, and counts as unreadable, what cannot be a share', () => {
    const { values, issue } = attrition(['9,Upper,250%,Open', '9,Upper,50%,Open']);
    expect(values).toEqual([null, 0.5]);
    expect(issue.unreadable).toBe(1);
  });

  it('projects the same number of leavers either way', () => {
    const leavers = (lines: string[]) => {
      const { data } = read(retention, [HEADER, ...lines].join('\n'));
      const engine = createEngine({ template: retention, viewKey: 'annual', data, loadedAt: Date.UTC(2026, 11, 1) });
      return engine.value('projectedLeave', engine.period()).value;
    };
    expect(leavers(['9,Upper,50%,Open', '10,Upper,25%,Open'])).toBe(0.75);
    expect(leavers(['9,Upper,0.5,Open', '10,Upper,0.25,Open'])).toBe(0.75);
    expect(leavers(['9,Upper,50,Open', '10,Upper,25,Open'])).toBe(0.75);
  });
});

describe('retention figures that cannot be right are left blank', () => {
  const { data } = read(retention, ['Grade,Division,Projected Attrition,Status', '9,Upper,1,Open', '10,Upper,1,Open'].join('\n'));
  const figures = (settings: Record<string, number>) => {
    const engine = createEngine({ template: retention, viewKey: 'annual', data, settings, loadedAt: Date.UTC(2026, 11, 1) });
    const value = (key: string) => engine.value(key, engine.period()).value;
    return { pool: value('pool'), returning: value('returning'), needed: value('needed'), rate: value('rate') };
  };

  it('gives the figures when the numbers make sense', () => {
    expect(figures({ enrolled: 100, graduating: 20, target: 100 })).toEqual({ pool: 80, returning: 78, needed: 22, rate: 0.025 });
  });

  it('gives none when the graduating class is larger than the school', () => {
    expect(figures({ enrolled: 20, graduating: 100, target: 100 })).toEqual({ pool: null, returning: null, needed: null, rate: null });
  });

  it('gives no returning students when more are leaving than could return', () => {
    expect(figures({ enrolled: 21, graduating: 20, target: 100 })).toMatchObject({ pool: 1, returning: null, needed: null });
  });
});

describe('IT Tickets without the agent replies column', () => {
  const csv = sample('tickets-sample.csv');
  const table = parseCsvText(csv);
  const without = { ...autoMatch(tickets.fields, table.columns), agentReplies: null };
  const data = applyMapping(tickets.fields, without, table);
  const engine = createEngine({ template: tickets, viewKey: 'quarterly', data });
  const period = engine.period();

  it('has no value for "no agent reply logged", instead of 100%', () => {
    expect(data.fieldKeys).not.toContain('agentReplies');
    expect(engine.hasMetric('noReplyShare')).toBe(false);
    expect(engine.hasMetric('opened')).toBe(true);
    expect(engine.value('noReplyShare', period).value).toBeNull();
    expect(engine.value('noReplyLogged', period).value).toBeNull();
  });

  it('writes no sentence about it', () => {
    for (const view of ['monthly', 'quarterly', 'annual'] as const) {
      const e = createEngine({ template: tickets, viewKey: view, data });
      const sentences = tickets.views[view]!.blocks.flatMap((block) => (block.kind === 'facts' ? writeFactItems(block.items, e, e.period()) : []));
      expect(sentences.map((s) => s.text).join(' ')).not.toMatch(/no agent reply/i);
    }
  });

  it('stores only the columns the report uses', () => {
    const all = applyMapping(tickets.fields, autoMatch(tickets.fields, table.columns), table);
    expect(all.fieldKeys).toEqual(['ticketId', 'subject', 'created', 'closed', 'status', 'assignedTo', 'firstReplyMinutes', 'closedBy', 'tags', 'agentReplies', 'updated']);
    expect(JSON.stringify(all.rows)).not.toMatch(/@/);
  });
});

describe('a total for part of a period is not set against a whole one', () => {
  // One entry a day from 1 July 2025 to 20 November 2026.
  const rows: (string | number)[][] = [];
  for (let at = Date.UTC(2025, 6, 1), n = 1; at <= Date.UTC(2026, 10, 20); at += 86_400_000, n += 1) rows.push([at, 'Plumbing', 10, `W${n}`]);
  const data = { fieldKeys: ['date', 'category', 'amount', 'id'], rows };
  const engineFor = (view: 'monthly' | 'quarterly' | 'annual') => createEngine({ template: generic, viewKey: view, data });

  it('compares whole months, and not the month the data stops in', () => {
    const engine = engineFor('monthly');
    const november = periodOf('month', Date.UTC(2026, 10, 5));
    const october = shiftPeriod(november, -1);
    const september = shiftPeriod(october, -1);
    expect(engine.comparable('entries', october, september)).toBe(true);
    expect(engine.comparable('entries', november, october)).toBe(false);
    // An average does not grow with the length of the period, so it can still be compared.
    expect(engine.comparable('amountAverage', november, october)).toBe(true);

    const [withComparison, plain] = standfirsts(generic.views.monthly!);
    expect(fillText(withComparison, { engine, period: october })).toBe('October 2026 had 31 entries, up from 30 in September 2026.');
    expect(fillText(withComparison, { engine, period: november })).toBeNull();
    expect(fillText(plain, { engine, period: november })).toBe('November 2026 had 20 entries.');
  });

  it('treats a month as whole when the data runs into its last day', () => {
    const untilNoon = createEngine({ template: generic, viewKey: 'monthly', data, asOf: Date.UTC(2026, 9, 31, 12) });
    const october = periodOf('month', Date.UTC(2026, 9, 5));
    expect(untilNoon.comparable('entries', october, shiftPeriod(october, -1))).toBe(true);
    const untilThe30th = createEngine({ template: generic, viewKey: 'monthly', data, asOf: Date.UTC(2026, 9, 30, 12) });
    expect(untilThe30th.comparable('entries', october, shiftPeriod(october, -1))).toBe(false);
  });

  it('does not say a year so far is down on the whole year before', () => {
    const engine = engineFor('annual');
    const year = engine.period();
    expect(year.label).toBe('2026–27');
    expect(engine.comparable('entries', year, shiftPeriod(year, -1, engine.yearStart))).toBe(false);
    const written = standfirsts(generic.views.annual!).map((way) => fillText(way, { engine, period: year })).find((text) => text !== null);
    expect(written).toBe('2026–27 had 143 entries.');

    const facts = generic.views.annual!.blocks.flatMap((block) => (block.kind === 'facts' ? writeFactItems(block.items, engine, year) : []));
    expect(facts[0].text).toBe('Plumbing is the largest category at 143 entries.');
    // The key figures offered for drafting carry no change either.
    const input = buildDraftInput(engine, year);
    expect(input.figures.find((figure) => figure.label === 'Entries')?.change).toBeNull();
  });

  it('shows each year once in the annual table', () => {
    const table = generic.views.annual!.blocks.find((block) => block.kind === 'table' && block.id === 'categoryTable');
    if (table?.kind !== 'table') throw new Error('template changed');
    expect(table.columns.map((column) => column.at ?? 'current')).toEqual(['current', 'previous']);
  });
});

describe('a daily attendance code the report does not know', () => {
  const HEADER = 'Student SIS ID,Student Name,Date,Daily Attendance Code';
  const lines = ['101,A,2026-11-02,Present', '102,B,2026-11-02,Field Trip', '103,C,2026-11-02,Field Trip', '104,D,2026-11-02,Remote', '105,E,2026-11-02,Absent', '106,F,2026-11-02,Late'];
  const november = periodOf('month', Date.UTC(2026, 10, 10));
  const sentences = (settings?: Record<string, unknown>) => {
    const { data } = read(daily, [HEADER, ...lines].join('\n'));
    const engine = createEngine({ template: daily, viewKey: 'monthly', data, settings });
    const facts = daily.views.monthly!.blocks.flatMap((block) => (block.kind === 'facts' ? writeFactItems(block.items, engine, november) : []));
    return { engine, text: facts.map((fact) => fact.text).join(' ') };
  };

  it('is counted, and the commonest one is named', () => {
    const { engine, text } = sentences();
    expect(engine.value('unknownCodes', november).value).toBe(3);
    expect(text).toContain('The code “Field Trip” is on 2 records and is not listed as present, absent or late, so those days are counted as attended.');
  });

  it('goes quiet once the code is put in a list', () => {
    const { engine, text } = sentences({ presentCodes: ['Present', 'Field Trip', 'Remote'] });
    expect(engine.value('unknownCodes', november).value).toBe(0);
    expect(text).not.toContain('is not listed');
  });

  it('says nothing about the sample file, whose codes are all known', () => {
    const { data } = read(daily, sample('attendance-daily-sample.csv'));
    const engine = createEngine({ template: daily, viewKey: 'annual', data });
    expect(engine.value('unknownCodes', engine.period()).value).toBe(0);
  });
});

describe('figures are worked out once', () => {
  const { data } = read(daily, sample('attendance-daily-sample.csv'));
  const engine = createEngine({ template: daily, viewKey: 'monthly', data });
  const october = periodOf('month', Date.UTC(2026, 9, 10));

  it('gives the same answer again without recounting', () => {
    const first = engine.value('attendanceRate', october);
    expect(engine.value('attendanceRate', october)).toBe(first);
    const filtered = engine.value('absentDays', october, { field: 'weekday', op: 'eq', value: 'Monday' });
    expect(engine.value('absentDays', october, { field: 'weekday', op: 'eq', value: 'Monday' })).toBe(filtered);
    expect(filtered.value).not.toBe(engine.value('absentDays', october).value);
  });

  it('hands out a breakdown the caller is free to reorder', () => {
    const first = engine.breakdown('absentDays', october, 'weekday');
    const names = first.map((group) => group.name);
    first.reverse();
    first.pop();
    expect(engine.breakdown('absentDays', october, 'weekday').map((group) => group.name)).toEqual(names);
  });
});
