import { describe, expect, it } from 'vitest';
import { classifyByKeywords, classifyByWords, deriveRows, wordsIn } from '../../src/engine/derive';
import { createEngine } from '../../src/engine/evaluate';
import { unmatchedValues } from '../../src/engine/unmatched';
import { validateTemplate, type KeywordRule, type Template } from '../../src/templates/schema';

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

function template(raw: unknown): Template {
  const checked = validateTemplate(raw);
  if (!checked.ok) throw new Error(checked.problems.join('\n'));
  return checked.template;
}

/** Rules for a grade column typed by hand. "Kestrel" stands for a school's own programme name that begins with K. */
const GRADES: KeywordRule[] = [
  { label: 'PK', keywords: ['pk', 'pre-k', 'prek'] },
  { label: 'JK', keywords: ['jk'] },
  { label: 'K', keywords: ['k', 'kindergarten'] },
  { label: 'Grade 1', keywords: ['1st', '1', 'first'] },
  { label: 'Grade 4', keywords: ['4th', '4'] },
  { label: 'Grade 5', keywords: ['5th', '5'] },
  { label: 'No grade given', keywords: ['staff', 'n/a'] },
];
const grade = (written: string) => classifyByWords([written], GRADES, 'Other');

describe('wordsIn', () => {
  it('splits at anything that is not a letter or a digit, and lowers the case', () => {
    expect(wordsIn('K-staff')).toEqual(['k', 'staff']);
    expect(wordsIn(' Yes-11/9 K families ')).toEqual(['yes', '11', '9', 'k', 'families']);
    expect(wordsIn('N/A')).toEqual(['n', 'a']);
    expect(wordsIn('  ')).toEqual([]);
  });
});

describe('rules that match whole words', () => {
  it('read a grade however it is typed', () => {
    expect(grade('K')).toBe('K');
    expect(grade('k')).toBe('K');
    expect(grade('1st')).toBe('Grade 1');
    expect(grade('1st ')).toBe('Grade 1');
    expect(grade(' JK')).toBe('JK');
    expect(grade('Grade 1')).toBe('Grade 1');
    expect(grade('5TH')).toBe('Grade 5');
  });

  it('do not find a short keyword inside a longer word', () => {
    // The whole point: "k" is not in "Kestrel", "staff" or "K12", and "1" is not in "11th".
    expect(grade('Kestrel 4th')).toBe('Grade 4');
    expect(grade('MS Staff')).toBe('No grade given');
    expect(grade('K12')).toBe('Other');
    expect(grade('11th')).toBe('Other');
    // The ordinary rules would have called all of these kindergarten.
    for (const written of ['Kestrel 4th', 'K12', 'Kitchen']) {
      expect(classifyByKeywords(written, GRADES, 'Other')).not.toBe('Other');
    }
  });

  it('find a grade beside the word staff', () => {
    // The grade's rule is tried before the one for staff.
    expect(grade('K-staff')).toBe('K');
    expect(grade('Staff, 5th')).toBe('Grade 5');
  });

  it('find a keyword of several words only where the words stand in a row', () => {
    // "pre-k" is tried before "k", and wins.
    expect(grade('Pre-K')).toBe('PK');
    expect(grade('pre k')).toBe('PK');
    expect(grade('N/A')).toBe('No grade given');
    // "n" and "a" apart are not "n/a".
    expect(grade('n then a')).toBe('Other');
    expect(grade('a/n')).toBe('Other');
  });

  it('give the fallback for a value no rule knows, and for nothing', () => {
    expect(grade('Room 12')).toBe('Other');
    expect(grade('')).toBe('Other');
    expect(classifyByWords(['K'], [{ label: 'Empty', keywords: ['', ' - '] }], 'Other')).toBe('Other');
  });

  it('never join the end of one text to the start of the next', () => {
    const rules = [{ label: 'First grade', keywords: ['grade 1'] }];
    expect(classifyByWords(['Grade 1'], rules, 'none')).toBe('First grade');
    expect(classifyByWords(['old grade', '1 of 2'], rules, 'none')).toBe('none');
    // Either text alone can match.
    expect(classifyByWords(['Room 12', 'Grade 1'], rules, 'none')).toBe('First grade');
  });

  it('read a yes however much is written after it', () => {
    const rules: KeywordRule[] = [
      { label: 'Not stated', keywords: ['n/a', 'na'] },
      { label: 'Yes', keywords: ['y', 'yes'] },
      { label: 'No', keywords: ['n', 'no'] },
    ];
    const notified = (written: string) => classifyByWords([written], rules, 'Not stated');
    expect(notified('Yes-11/9 K families ')).toBe('Yes');
    expect(notified('Yes 10/15')).toBe('Yes');
    expect(notified('Y')).toBe('Yes');
    expect(notified('No ')).toBe('No');
    expect(notified('N')).toBe('No');
    expect(notified('N/A')).toBe('Not stated');
    expect(notified('Maybe')).toBe('Not stated');
  });
});

const raw = {
  id: 'grades-test',
  name: 'Grades test',
  description: 'For tests.',
  version: 1,
  fields: [
    { key: 'date', label: 'Date', type: 'date', required: true },
    { key: 'gradeWritten', label: 'Grade as written', type: 'text' },
  ],
  settings: [
    { key: 'grades', label: 'Grades', type: 'keywordRules', default: GRADES },
    {
      key: 'divisions',
      label: 'Divisions',
      type: 'keywordRules',
      default: [
        { label: 'Lower', keywords: ['pk', 'jk', 'k', 'grade 1', 'grade 4', 'grade 5'] },
        { label: 'Middle', keywords: ['ms', 'grade 6'] },
      ],
    },
  ],
  derived: [
    { kind: 'keywordClass', key: 'grade', label: 'Grade', sources: ['gradeWritten'], rulesSetting: 'grades', match: 'wholeWords', emptyWhenBlank: true, flagUnmatched: true },
    // The division is read from the tidied grade, and from what was written, which may say more ("MS Staff").
    { kind: 'keywordClass', key: 'division', label: 'Division', sources: ['grade', 'gradeWritten'], rulesSetting: 'divisions', match: 'wholeWords', fallback: 'Not given' },
  ],
  metrics: [{ kind: 'count', key: 'entries', label: 'Entries' }],
  views: { monthly: { summary: 'm', dateField: 'date', blocks: [] } },
};

describe('rules that match the first words only', () => {
  const rules: KeywordRule[] = [
    { label: 'Yes', keywords: ['y', 'yes'] },
    { label: 'No', keywords: ['n', 'no', 'n/a', 'not'] },
  ];
  const notified = (written: string) => classifyByWords([written], rules, 'Not stated', true);

  it('go by how the text begins, whatever follows', () => {
    expect(notified('Y')).toBe('Yes');
    expect(notified('Yes-11/9 K families ')).toBe('Yes');
    expect(notified('Yes - not all families')).toBe('Yes');
    expect(notified('yes (no names)')).toBe('Yes');
    expect(notified('Yes, n/a for staff')).toBe('Yes');
    expect(notified('  No ')).toBe('No');
    expect(notified('N/A')).toBe('No');
    expect(notified('Not sent yet, yes on Monday')).toBe('No');
  });

  it('give the fallback when the text begins with no keyword, or is empty', () => {
    expect(notified('Sent, yes')).toBe('Not stated');
    expect(notified('Yep')).toBe('Not stated');
    expect(notified('')).toBe('Not stated');
  });

  it('match a keyword of several words only at the start', () => {
    const many: KeywordRule[] = [{ label: 'Hit', keywords: ['not yet'] }];
    expect(classifyByWords(['Not yet sent'], many, 'none', true)).toBe('Hit');
    expect(classifyByWords(['Sent? Not yet'], many, 'none', true)).toBe('none');
    expect(classifyByWords(['Not'], many, 'none', true)).toBe('none');
  });
});

describe('a template with whole-word rules', () => {
  const t = template(raw);
  const written = ['K', 'Kestrel 4th', 'K12', 'k12', 'Room 12', null, 'MS Staff', '1st', '  '];
  const data = { fieldKeys: ['date', 'gradeWritten'], rows: written.map((value, i) => [day(2031, 11, 3 + i), value]) };

  it('tidies the grade, leaves an empty one empty, and reads a division from both', () => {
    const settings = Object.fromEntries(t.settings.map((s) => [s.key, s.default]));
    const rows = deriveRows(t, data, settings, 0);
    expect(rows.map((row) => row.grade)).toEqual(['K', 'Grade 4', 'Other', 'Other', 'Other', null, 'No grade given', 'Grade 1', null]);
    expect(rows.map((row) => row.division)).toEqual(['Lower', 'Lower', 'Not given', 'Not given', 'Not given', 'Not given', 'Middle', 'Lower', 'Not given']);
  });

  it('says which written values no rule matched, most common first, and not the empty ones', () => {
    const engine = createEngine({ template: t, viewKey: 'monthly', data });
    expect(unmatchedValues(engine)).toEqual([{ label: 'Grade as written', setting: 'grades', rules: 'Grades', rows: 3, values: ['K12', 'Room 12'] }]);
  });

  it('stops saying so once a rule is added for them', () => {
    const grades = [{ label: 'Grade 8', keywords: ['k12'] }, { label: 'Clinic', keywords: ['room 12'] }, ...GRADES];
    const engine = createEngine({ template: t, viewKey: 'monthly', data, settings: { grades } });
    expect(unmatchedValues(engine)).toEqual([]);
    expect(engine.rows.map((row) => row.grade).slice(2, 5)).toEqual(['Grade 8', 'Grade 8', 'Clinic']);
  });

  it('says nothing for rules that did not ask to be watched', () => {
    const quiet = structuredClone(raw);
    delete (quiet.derived[0] as { flagUnmatched?: boolean }).flagUnmatched;
    expect(unmatchedValues(createEngine({ template: template(quiet), viewKey: 'monthly', data }))).toEqual([]);
  });

  it('keeps the old way of matching for a template that does not ask', () => {
    const anywhere = structuredClone(raw);
    delete (anywhere.derived[0] as { match?: string }).match;
    const engine = createEngine({ template: template(anywhere), viewKey: 'monthly', data });
    // "k" is found inside "Kestrel" and "K12", as it always was.
    expect(engine.rows.map((row) => row.grade).slice(0, 4)).toEqual(['K', 'K', 'K', 'K']);
  });
});
