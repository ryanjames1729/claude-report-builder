import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { fillText } from '../src/engine/facts';
import { formatValue } from '../src/engine/format';
import { subPeriods } from '../src/engine/periods';
import { numbersIn, whatIfRows } from '../src/report/blocks/WhatIf';
import { standfirsts, validateTemplate, viewLabel, viewsOf } from '../src/templates/schema';

const raw = () => JSON.parse(readFileSync(new URL('../templates/retention.json', import.meta.url), 'utf8'));
const loaded = validateTemplate(raw());
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

function read(csv: string) {
  const table = parseCsvText(csv);
  const mapping = autoMatch(template.fields, table.columns);
  return { mapping, data: applyMapping(template.fields, mapping, table) };
}
const HEADER =
  'Date Added,First,Last,Grade,Division,Projected Attrition,Projected Return,Status,Competitor School,Transcript/Recs Requested,Notes,Retention Committee Action Items,Reason for Withdrawal';

describe('the Retention template', () => {
  it('is one report for the whole list', () => {
    expect(viewsOf(template)).toEqual(['annual']);
    expect(viewLabel(template, 'annual')).toBe('Whole list');
    expect(template.views.annual!.dateField).toBeUndefined();
  });

  it('holds student data for the session unless the user chooses otherwise', () => {
    expect(template.defaultRetention).toBe('session');
  });

  it('has no field a student name could go in', () => {
    expect(template.fields.map((f) => f.key)).toEqual(['attrition', 'grade', 'division', 'dateAdded', 'status', 'competitor', 'transcript', 'notes', 'action']);
  });
});

describe('Retention on a list counted by hand', () => {
  // Six students. Chances of leaving add up to 1 + 1 + 0.75 + 0.5 + 0.25 + 0.5 = 4.
  const csv = [
    HEADER,
    '08/20/2026,Ada,Stone,Grade 8,Middle,1,0,Mid-Year Withdrawal,North School,Yes,Relocation,N/A,',
    '09/02/2026,Ben,Reed,Grade 8,Middle,1,0,,North School,Yes,Financial; Social,Met with the head,',
    '09/15/2026,Cy,Vale,Grade 5,Lower,0.75,0.25,,East School,Not Yet,Financial,,',
    '10/01/2026,Di,Moss,Grade 5,Lower,0.5,0.5,,,,"Social; Financial; social",N/A,',
    '10/06/2026,Ed,Hale,Grade 10,Upper,0.25,0.75,,North School,,,Tour offered,',
    ',Flo,Park,Kindergarten,Lower,0.5,0.5,,,yes,Exploring Options,,',
  ].join('\n');
  const { mapping, data } = read(csv);
  const engine = createEngine({ template, viewKey: 'annual', data });
  const period = engine.period();
  const value = (key: string, e = engine) => e.value(key, period).value;
  const groups = (key: string, by: string) => new Map(engine.breakdown(key, period, by).map((g) => [g.name, g.result.value]));
  const planned = createEngine({ template, viewKey: 'annual', data, settings: { enrolled: 100, graduating: 20, target: 90 } });

  it('matches the columns it needs and leaves the names behind', () => {
    for (const field of template.fields) expect(mapping[field.key], field.key).not.toBeNull();
    expect(data.fieldKeys).toEqual(template.fields.map((f) => f.key));
    for (const name of ['Ada', 'Stone', 'Reed', 'Vale', 'Moss', 'Hale', 'Park']) expect(JSON.stringify(data.rows)).not.toContain(name);
    for (const issue of Object.values(data.issues)) expect(issue.unreadable).toBe(0);
  });

  it('counts every row, with or without a date', () => {
    expect(engine.undated).toBe(true);
    expect(engine.datedByFile).toBe(true);
    // The school year that holds the latest date on the list.
    expect(period.label).toContain('2026');
    expect(value('onList')).toBe(6);
  });

  it('adds up each chance of leaving', () => {
    expect(value('projectedLeave')).toBe(4);
    expect(value('projectedStay')).toBe(2);
    expect(value('leaving')).toBe(2);
    expect(value('likely')).toBe(5);
    expect(value('withdrawn')).toBe(1);
  });

  it('counts signals without reading their text into the report', () => {
    // "Yes" in any case counts; "Not Yet" and blank do not.
    expect(value('transcripts')).toBe(3);
    // "N/A" and blank are no action.
    expect(value('withAction')).toBe(2);
    // An even chance or higher, not already gone, nothing recorded: Cy, Di and Flo.
    expect(value('openNoAction')).toBe(3);
  });

  it('gives no rate or forecast until enrolment is typed in', () => {
    for (const key of ['enrolled', 'pool', 'rate', 'returning', 'target', 'needed', 'returningBest', 'neededWorst']) expect(value(key), key).toBeNull();
    // The graduating class may truly be none.
    expect(value('graduating')).toBe(0);
    expect(fillText(standfirsts(template.views.annual!)[0], { engine, period })).toBeNull();
    expect(fillText(standfirsts(template.views.annual!)[2], { engine, period })).toBe(
      '6 students are on the retention watch list. Weighted by how likely each is to leave, 4 are projected to leave and 2 to return.',
    );
  });

  it('works out the rate and the forecast from the numbers typed in', () => {
    expect(value('pool', planned)).toBe(80);
    expect(value('rate', planned)).toBeCloseTo(4 / 80, 12);
    expect(value('returning', planned)).toBe(76);
    expect(value('needed', planned)).toBe(14);
    // At best only the two marked as leaving go; at worst all six do.
    expect(value('returningBest', planned)).toBe(78);
    expect(value('neededBest', planned)).toBe(12);
    expect(value('returningWorst', planned)).toBe(74);
    expect(value('neededWorst', planned)).toBe(16);
    expect(fillText(standfirsts(template.views.annual!)[0], { engine: planned, period })).toBe(
      '6 students are on the retention watch list and 4 of them are projected to leave, which is 5.0% of the 80 students who could return. That leaves 76 returning students, so 14 new students are needed to reach 90.',
    );
  });

  it('gives a rate without a target, and no count of new students', () => {
    const noTarget = createEngine({ template, viewKey: 'annual', data, settings: { enrolled: 100, graduating: 20 } });
    expect(value('rate', noTarget)).toBeCloseTo(0.05, 12);
    expect(value('needed', noTarget)).toBeNull();
  });

  it('splits by division, grade and chance of leaving', () => {
    expect(groups('projectedLeave', 'division')).toEqual(new Map([['Middle', 2], ['Lower', 1.75], ['Upper', 0.25]]));
    expect(groups('onList', 'grade')).toEqual(new Map([['Grade 5', 2], ['Grade 8', 2], ['Grade 10', 1], ['Kindergarten', 1]]));
    const bands = ['Leaving', 'Likely to leave', 'Even chance', 'Likely to stay'];
    expect(engine.breakdown('onList', period, 'band', { groups: bands }).map((g) => g.result.value)).toEqual([2, 1, 2, 1]);
  });

  it('gives a rate by division once every division on the list has its enrolment', () => {
    expect(value('divisionRate')).toBeNull();
    const byDivision = createEngine({
      template,
      viewKey: 'annual',
      data,
      settings: { enrollmentByDivision: [{ label: 'Lower', value: 35 }, { label: 'Middle', value: 20 }, { label: 'Upper', value: 25 }] },
    });
    const rates = new Map(byDivision.breakdown('divisionRate', period, 'division').map((g) => [g.name, g.result.value]));
    expect(rates.get('Middle')).toBeCloseTo(2 / 20, 12);
    expect(rates.get('Lower')).toBeCloseTo(1.75 / 35, 12);
    expect(rates.get('Upper')).toBeCloseTo(0.25 / 25, 12);
  });

  it('counts a student once under each reason in the notes', () => {
    // "Social; Financial; social" is two reasons, not three.
    expect(groups('noted', 'reason')).toEqual(new Map([['Financial', 3], ['Social', 2], ['Exploring Options', 1], ['Relocation', 1]]));
    // Five students have a note, though the reasons add up to seven.
    expect(value('noted')).toBe(5);
  });

  it('counts schools only for students who named one', () => {
    expect(groups('naming', 'competitor')).toEqual(new Map([['North School', 3], ['East School', 1]]));
  });

  it('charts when students were added, by the date on each row', () => {
    const months = subPeriods(period, 'month', engine.yearStart);
    const added = new Map(months.filter((m) => engine.covers(m, 'added')).map((m) => [m.label, engine.value('added', m).value]));
    expect(added).toEqual(new Map([['August 2026', 1], ['September 2026', 2], ['October 2026', 2]]));
    // The row with no date is on the list but in no month.
    expect([...added.values()].reduce((a, b) => a! + b!, 0)).toBe(5);
    expect(engine.value('addedLeave', months.find((m) => m.label === 'September 2026')!).value).toBe(1.75);
    // Months before the first date and after the last have nothing to show, not a zero.
    expect(engine.covers(months.find((m) => m.label === 'July 2026')!, 'added')).toBe(false);
    expect(engine.covers(months.find((m) => m.label === 'December 2026')!, 'added')).toBe(false);
  });

  it('still counts the list when the file has no date column', () => {
    const noDates = read(csv.split('\n').map((line) => line.slice(line.indexOf(',') + 1)).join('\n'));
    expect(noDates.data.fieldKeys).not.toContain('dateAdded');
    const e = createEngine({ template, viewKey: 'annual', data: noDates.data, loadedAt: Date.UTC(2026, 11, 4, 10) });
    expect(e.datedByFile).toBe(false);
    expect(e.value('onList', e.period()).value).toBe(6);
    expect(e.value('projectedLeave', e.period()).value).toBe(4);
    expect(e.hasField('dateAdded')).toBe(false);
  });
});

describe('Retention when a division does not match the grade', () => {
  // Ten students. Grade 5 is mostly Lower and Grade 8 mostly Middle, with one of each recorded
  // elsewhere. Grade 3 is split evenly, so it has no usual division. One Grade 10 has none typed.
  const csv = [
    HEADER,
    '09/01/2026,A,A,Grade 5,Lower,1,0,,,,,,',
    '09/01/2026,B,B,Grade 5,Lower,0.5,0.5,,,,,,',
    '09/01/2026,C,C,Grade 5,Middle,0.5,0.5,,,,,,',
    '09/01/2026,D,D,Grade 8,Middle,1,0,,,,,,',
    '09/01/2026,E,E,Grade 8,Middle,0.75,0.25,,,,,,',
    '09/01/2026,F,F,Grade 8,Upper,0.25,0.75,,,,,,',
    '09/01/2026,G,G,Grade 3,Lower,0.5,0.5,,,,,,',
    '09/01/2026,H,H,Grade 3,Middle,0.25,0.75,,,,,,',
    '09/01/2026,I,I,Grade 10,Upper,0.5,0.5,,,,,,',
    '09/01/2026,J,J,Grade 10,,0.25,0.75,,,,,,',
  ].join('\n');
  const { data } = read(csv);
  const engine = createEngine({ template, viewKey: 'annual', data });
  const period = engine.period();
  const groups = (by: string) => new Map(engine.breakdown('projectedLeave', period, by).map((g) => [g.name, g.result.value]));
  const sentence = template.views.annual!.blocks.flatMap((b) => (b.kind === 'facts' ? b.items : [])).find((item) => item.text.includes('{offGrade}'))!;

  it('counts the students whose division is not the usual one for their grade', () => {
    // The Grade 5 in Middle and the Grade 8 in Upper. Grade 3 has no usual division, and a blank is not a mismatch.
    expect(engine.value('offGrade', period).value).toBe(2);
    expect(fillText(sentence.text, { engine, period })).toBe(
      'For 2 of the 10 students, the division recorded is not the usual one for their grade, so the list is shown both ways: by the division recorded, and by the division their grade usually belongs to.',
    );
  });

  it('keeps the table by division as typed', () => {
    const typed = groups('division');
    expect(typed.get('Lower')).toBe(2);
    expect(typed.get('Middle')).toBe(2.5);
    expect(typed.get('Upper')).toBe(0.75);
  });

  it('adds a table that goes by grade', () => {
    // Grade 5 to Lower, Grade 8 to Middle, Grade 3 left as typed, and the blank Grade 10 to Upper.
    expect(groups('gradeDivision')).toEqual(new Map([['Lower', 2.5], ['Middle', 2.25], ['Upper', 0.75]]));
    const block = template.views.annual!.blocks.find((b) => 'id' in b && b.id === 'byGradeDivision')!;
    expect(block).toMatchObject({ kind: 'table', by: 'gradeDivision', needsValue: 'offGrade', needs: ['division'] });
  });

  it('leaves the second table off when every division matches its grade', () => {
    const tidy = read([HEADER, '09/01/2026,A,A,Grade 5,Lower,1,0,,,,,,', '09/01/2026,D,D,Grade 8,Middle,1,0,,,,,,'].join('\n'));
    const same = createEngine({ template, viewKey: 'annual', data: tidy.data });
    // No value, so the block that needs it is not drawn and the sentence is not written.
    expect(same.value('offGrade', same.period()).value).toBeNull();
  });

  it('does without the division column', () => {
    const table = parseCsvText(csv);
    const mapping = { ...autoMatch(template.fields, table.columns), division: null };
    const bare = createEngine({ template, viewKey: 'annual', data: applyMapping(template.fields, mapping, table) });
    expect(bare.hasField('division')).toBe(false);
    expect(bare.value('offGrade', bare.period()).value).toBeNull();
    expect(bare.value('projectedLeave', bare.period()).value).toBe(5.5);
  });
});

describe('Retention on the made-up sample', () => {
  // Counted here from the file's text, apart from the engine.
  const text = readFileSync(new URL('../samples/retention-sample.csv', import.meta.url), 'utf8');
  const table = parseCsvText(text);
  const col = (name: string) => table.columns.indexOf(name);
  const chances = table.rows.map((row) => Number(row[col('Projected Attrition')]));
  const total = chances.reduce((a, b) => a + b, 0);
  const { data } = read(text);
  const settings = { enrolled: 480, graduating: 36, target: 470 };
  const engine = createEngine({ template, viewKey: 'annual', data, settings });
  const period = engine.period();
  const value = (key: string) => engine.value(key, period).value;

  it('has the figures the browser tests expect', () => {
    expect(table.rows).toHaveLength(52);
    expect(total).toBeCloseTo(34.05, 9);
    expect(chances.filter((c) => c >= 1)).toHaveLength(16);
    expect(table.rows.filter((row) => row[col('Status')] === 'Mid-Year Withdrawal')).toHaveLength(5);
    expect(table.rows.filter((row) => row[col('Transcript/Recs Requested')] === 'Yes')).toHaveLength(17);
  });

  it('agrees with the counts from the text', () => {
    expect(value('onList')).toBe(52);
    expect(value('projectedLeave')).toBeCloseTo(total, 9);
    expect(value('leaving')).toBe(16);
    expect(value('withdrawn')).toBe(5);
    expect(value('transcripts')).toBe(17);
    expect(value('rate')).toBeCloseTo(total / 444, 9);
    expect(value('returning')).toBeCloseTo(444 - total, 9);
    expect(value('needed')).toBeCloseTo(470 - (444 - total), 9);
  });

  it('shows two students in a division ahead of their grade, and the list both ways', () => {
    // Counted from the text: the division typed, and the division of the other students in the same grade.
    const typed = new Map<string, number>();
    const usual = new Map<string, number>();
    const usualOf = new Map<string, string>();
    for (const row of table.rows) {
      const grade = String(row[col('Grade')]);
      const others = table.rows.filter((r) => r[col('Grade')] === grade).map((r) => String(r[col('Division')]));
      const tally = [...new Set(others)].map((name) => [name, others.filter((o) => o === name).length] as const).sort((a, b) => b[1] - a[1]);
      usualOf.set(grade, tally[0][0]);
    }
    let off = 0;
    table.rows.forEach((row, i) => {
      const division = String(row[col('Division')]);
      const byGrade = usualOf.get(String(row[col('Grade')]))!;
      typed.set(division, (typed.get(division) ?? 0) + chances[i]);
      usual.set(byGrade, (usual.get(byGrade) ?? 0) + chances[i]);
      if (division !== byGrade) off += 1;
    });
    expect(off).toBe(2);
    expect(value('offGrade')).toBe(2);
    for (const [by, expected] of [['division', typed], ['gradeDivision', usual]] as const) {
      const got = new Map(engine.breakdown('projectedLeave', period, by).map((g) => [g.name, g.result.value ?? 0]));
      expect([...got.keys()].sort(), by).toEqual([...expected.keys()].sort());
      for (const [name, sum] of expected) expect(got.get(name), `${by} ${name}`).toBeCloseTo(sum, 9);
    }
    // The figures the browser tests look for.
    expect(typed.get('Middle School')).toBeCloseTo(15.6, 9);
    expect(typed.get('Lower School')).toBeCloseTo(10.85, 9);
    expect(typed.get('Upper School')).toBeCloseTo(7.6, 9);
    expect(usual.get('Middle School')).toBeCloseTo(15.35, 9);
    expect(usual.get('Lower School')).toBeCloseTo(11.35, 9);
    expect(usual.get('Upper School')).toBeCloseTo(7.35, 9);
  });

  it('adds up to the same total by division, by grade and by month added', () => {
    for (const by of ['division', 'gradeDivision', 'grade', 'band']) {
      const parts = engine.breakdown('projectedLeave', period, by).reduce((sum, g) => sum + (g.result.value ?? 0), 0);
      expect(parts, by).toBeCloseTo(total, 9);
    }
    const months = subPeriods(period, 'month', engine.yearStart).filter((m) => engine.covers(m, 'added'));
    expect(months.map((m) => m.label)).toEqual(['August 2026', 'September 2026', 'October 2026', 'November 2026']);
    expect(months.reduce((sum, m) => sum + engine.value('added', m).value!, 0)).toBe(52);
  });

  it('writes part-students without needless decimals', () => {
    const metric = template.metrics.find((m) => m.key === 'projectedLeave')!;
    expect(formatValue(metric, 34.05)).toBe('34.05');
    expect(formatValue(metric, 45.2)).toBe('45.2');
    expect(formatValue(metric, 3)).toBe('3');
    expect(formatValue(metric, 0.75)).toBe('0.75');
  });
});

describe('the planning table', () => {
  it('reads the numbers out of a list setting', () => {
    expect(numbersIn(['10', ' 12% ', '10.5', 'ten', '', '10', '-3', '1,200'])).toEqual([10, 10.5, 12, 1200]);
    expect(numbersIn(undefined)).toEqual([]);
  });

  it('takes the loss from the base and adds the newcomers', () => {
    const rows = whatIfRows(556, [10, 12], [90, 100], 45.2 / 556, 590);
    expect(rows.map((r) => r.fromData)).toEqual([true, false, false]);
    // 556 − 45.2 + 90 = 600.8
    expect(rows[0].lost).toBeCloseTo(45.2, 9);
    expect(rows[0].cells.map((c) => Math.round(c.value))).toEqual([601, 611]);
    // 10%: 556 − 55.6 + 90 = 590.4, which shows as 590 and reaches a target of 590.
    expect(rows[1].cells.map((c) => [Math.round(c.value), c.meets])).toEqual([[590, true], [600, true]]);
    // 12%: 556 − 66.72 + 100 = 589.28, which shows as 589 and does not.
    expect(rows[2].cells.map((c) => [Math.round(c.value), c.meets])).toEqual([[579, false], [589, false]]);
  });

  it('marks nothing without a target, and has no first row without a rate', () => {
    const rows = whatIfRows(100, [10], [5], null, null);
    expect(rows).toHaveLength(1);
    expect(rows[0].cells).toEqual([{ add: 5, value: 95, meets: false }]);
  });
});

describe('template checks added for this report', () => {
  const problems = (change: (t: ReturnType<typeof raw>) => void) => {
    const t = raw();
    change(t);
    const result = validateTemplate(t);
    return result.ok ? [] : result.problems;
  };
  const metric = (t: ReturnType<typeof raw>, key: string) => t.metrics.find((m: { key: string }) => m.key === key);

  it('refuses a metric that is worked out from itself', () => {
    const found = problems((t) => {
      metric(t, 'pool').minus = 'needed';
    });
    expect(found.some((p) => p.endsWith('is worked out from itself'))).toBe(true);
  });

  it('refuses a typed-in number that is not a number setting', () => {
    expect(problems((t) => (metric(t, 'target').setting = 'attritionRates'))).toEqual(['metrics.target: setting "attritionRates" must be of type number']);
    expect(problems((t) => (metric(t, 'target').setting = 'nowhere'))).toEqual(['metrics.target: "nowhere" is not a setting in this template']);
  });

  it('refuses a planning table that points at something missing', () => {
    const table = (t: ReturnType<typeof raw>) => t.views.annual.blocks.find((b: { kind: string }) => b.kind === 'whatIf');
    expect(problems((t) => (table(t).base = 'nothing'))).toEqual(['views.annual.blocks.scenarios: "nothing" is not a metric in this template']);
    expect(problems((t) => (table(t).rates = 'enrolled'))).toEqual(['views.annual.blocks.scenarios: setting "enrolled" must be of type list']);
  });

  it('refuses a split of a field that does not exist', () => {
    expect(problems((t) => (t.derived[1].source = 'remarks'))[0]).toBe('derived.reason: "remarks" is not a field in this template');
  });
});
