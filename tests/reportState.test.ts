import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, parseBackup, restoreBackup } from '../src/data/backup';
import {
  addQuestion, answerTextId, browserReportStore, clearAllTexts, clearText, emptyReport, isPristine, MAX_QUESTIONS, ownAnswerTextId, questionsOf,
  removeQuestion, reportId, setQuestionMetric, setQuestionText, setScheme, setSetting, setText, textsFor,
} from '../src/data/reportState';
import { memoryStore } from '../src/data/store';

const NOW = Date.UTC(2027, 3, 1);
const NOV = Date.UTC(2026, 10, 1);
const OCT = Date.UTC(2026, 9, 1);

describe('report state', () => {
  const fresh = () => emptyReport('it-tickets', 'Help desk tickets', NOW);

  it('belongs to a report type and a dataset name, whatever its capitals', () => {
    expect(reportId('it-tickets', ' Help Desk Tickets ')).toBe('it-tickets|help desk tickets');
    expect(fresh().id).toBe('it-tickets|help desk tickets');
    expect(isPristine(fresh())).toBe(true);
  });

  it('keeps text edits apart by period and by view', () => {
    let state = setText(fresh(), 'monthly', NOV, 'title', 'November at a glance', 'IT Tickets: November 2026', NOW);
    state = setText(state, 'monthly', OCT, 'title', 'October', 'IT Tickets: October 2026', NOW);
    state = setText(state, 'quarterly', OCT, 'title', 'Q4', 'IT Tickets: Q4 2026', NOW);

    expect(textsFor(state, 'monthly', NOV).title.text).toBe('November at a glance');
    expect(textsFor(state, 'monthly', OCT).title.text).toBe('October');
    expect(textsFor(state, 'quarterly', OCT).title.text).toBe('Q4');
    expect(textsFor(state, 'annual', OCT)).toEqual({});
    expect(isPristine(state)).toBe(false);
  });

  it('remembers the automatic text an edit replaced, and drops an edit that matches it', () => {
    let state = setText(fresh(), 'monthly', NOV, 'standfirst', 'My words', 'Auto words', NOW);
    expect(textsFor(state, 'monthly', NOV).standfirst).toEqual({ text: 'My words', auto: 'Auto words' });
    state = setText(state, 'monthly', NOV, 'standfirst', 'Auto words', 'Auto words', NOW);
    expect(isPristine(state)).toBe(true);
  });

  it('keeps an empty edit, which means the text was removed', () => {
    const state = setText(fresh(), 'monthly', NOV, 'fact:patterns:2', '', 'A sentence', NOW);
    expect(textsFor(state, 'monthly', NOV)['fact:patterns:2'].text).toBe('');
  });

  it('clears one edit or a whole period', () => {
    let state = setText(fresh(), 'monthly', NOV, 'title', 'A', 'a', NOW);
    state = setText(state, 'monthly', NOV, 'kicker', 'B', 'b', NOW);
    expect(Object.keys(textsFor(clearText(state, 'monthly', NOV, 'title', NOW), 'monthly', NOV))).toEqual(['kicker']);
    expect(isPristine(clearAllTexts(state, 'monthly', NOV, NOW))).toBe(true);
  });

  it('stores only settings that differ from the default', () => {
    let state = setSetting(fresh(), 'resolveTargetHours', 48, 24, NOW);
    expect(state.settings).toEqual({ resolveTargetHours: 48 });
    state = setSetting(state, 'closedStatuses', ['Closed'], ['Closed'], NOW);
    expect(state.settings).toEqual({ resolveTargetHours: 48 });
    state = setSetting(state, 'resolveTargetHours', 24, 24, NOW);
    expect(isPristine(state)).toBe(true);
  });

  it('sets and unsets the colour scheme', () => {
    const state = setScheme(fresh(), 'grayscale', NOW);
    expect(state.scheme).toBe('grayscale');
    expect(isPristine(setScheme(state, undefined, NOW))).toBe(true);
  });

  it('does not change the state it was given', () => {
    const before = fresh();
    setText(before, 'monthly', NOV, 'title', 'A', 'a', NOW);
    setSetting(before, 'x', 1, 0, NOW);
    expect(before).toEqual(fresh());
  });
});

describe('questions for the report to answer', () => {
  const fresh = () => emptyReport('daily-attendance', 'Attendance', NOW);
  const LATER = NOW + 5000;

  it('are added in order, tidied, each with an id of its own', () => {
    let state = addQuestion(fresh(), '  Did absences   go up?  ', LATER);
    state = addQuestion(state, 'Why did attendance fall?', LATER);
    expect(questionsOf(state)).toEqual([
      { id: 'q1', text: 'Did absences go up?' },
      { id: 'q2', text: 'Why did attendance fall?' },
    ]);
    expect(state.updatedAt).toBe(LATER);
    // A report with questions is worth keeping.
    expect(isPristine(state)).toBe(false);
    expect(questionsOf(fresh())).toEqual([]);
    expect(questionsOf(undefined)).toEqual([]);
  });

  it('ignore an empty question, and stop at the most a report holds', () => {
    const before = fresh();
    expect(addQuestion(before, '   ', LATER)).toBe(before);
    let state = before;
    for (let i = 1; i <= MAX_QUESTIONS + 3; i++) state = addQuestion(state, `Question ${i}?`, LATER);
    expect(questionsOf(state)).toHaveLength(MAX_QUESTIONS);
    expect(questionsOf(state).at(-1)?.text).toBe(`Question ${MAX_QUESTIONS}?`);
    expect(addQuestion(state, 'x'.repeat(500), LATER)).toBe(state);
    expect(questionsOf(addQuestion(fresh(), 'x'.repeat(500), LATER))[0].text).toHaveLength(200);
  });

  it('can be reworded without losing their place, their figure or their answers', () => {
    let state = addQuestion(addQuestion(fresh(), 'Did absences go up?', LATER), 'Second?', LATER);
    state = setQuestionMetric(state, 'q1', 'lateDays', LATER);
    state = setText(state, 'monthly', NOV, answerTextId('q1'), 'Mine', 'Auto', LATER);
    state = setQuestionText(state, 'q1', 'Were more students late?', LATER);
    expect(questionsOf(state)).toEqual([
      { id: 'q1', text: 'Were more students late?', metric: 'lateDays' },
      { id: 'q2', text: 'Second?' },
    ]);
    expect(textsFor(state, 'monthly', NOV)[answerTextId('q1')].text).toBe('Mine');
    // An empty rewording, the same wording, and a question that is not there change nothing.
    expect(setQuestionText(state, 'q1', '  ', LATER)).toBe(state);
    expect(setQuestionText(state, 'q1', 'Were more students late?', LATER)).toBe(state);
    expect(setQuestionText(state, 'q9', 'Hello?', LATER)).toBe(state);
  });

  it('hold the figure the user chose: one of the report’s, none, or back to matching by words', () => {
    let state = addQuestion(fresh(), 'Did absences go up?', LATER);
    state = setQuestionMetric(state, 'q1', 'lateDays', LATER);
    expect(questionsOf(state)[0]).toEqual({ id: 'q1', text: 'Did absences go up?', metric: 'lateDays' });
    state = setQuestionMetric(state, 'q1', null, LATER);
    expect(questionsOf(state)[0].metric).toBeNull();
    state = setQuestionMetric(state, 'q1', undefined, LATER);
    expect(questionsOf(state)[0]).toEqual({ id: 'q1', text: 'Did absences go up?' });
    expect(setQuestionMetric(state, 'q9', 'lateDays', LATER)).toBe(state);
  });

  it('take their answers with them when removed, in every period and view, and leave other text alone', () => {
    let state = addQuestion(addQuestion(fresh(), 'First?', LATER), 'Second?', LATER);
    state = setText(state, 'monthly', NOV, answerTextId('q1'), 'Reworded', 'Auto', LATER);
    state = setText(state, 'monthly', OCT, ownAnswerTextId('q1'), 'Flu season.', '', LATER);
    state = setText(state, 'quarterly', OCT, answerTextId('q1'), 'Quarterly words', 'Auto', LATER);
    state = setText(state, 'monthly', NOV, answerTextId('q2'), 'Second answer', 'Auto', LATER);
    state = setText(state, 'monthly', NOV, 'title', 'My headline', 'Auto headline', LATER);

    state = removeQuestion(state, 'q1', LATER);
    expect(questionsOf(state)).toEqual([{ id: 'q2', text: 'Second?' }]);
    expect(Object.keys(textsFor(state, 'monthly', NOV)).sort()).toEqual([answerTextId('q2'), 'title']);
    expect(textsFor(state, 'monthly', OCT)).toEqual({});
    expect(textsFor(state, 'quarterly', OCT)).toEqual({});
    expect(JSON.stringify(state)).not.toMatch(/Reworded|Flu season|Quarterly words/);

    // A question added after one was removed does not pick up the old one's answers.
    state = removeQuestion(state, 'q2', LATER);
    state = clearText(state, 'monthly', NOV, 'title', LATER);
    expect(isPristine(state)).toBe(true);
    expect(state.questions).toBeUndefined();
    expect(questionsOf(addQuestion(state, 'Again?', LATER))[0].id).toBe('q1');
    expect(removeQuestion(state, 'q7', LATER)).toBe(state);
  });

  it('do not change the state they were given', () => {
    const before = addQuestion(fresh(), 'First?', LATER);
    const copy = structuredClone(before);
    setQuestionText(before, 'q1', 'Other?', LATER);
    setQuestionMetric(before, 'q1', null, LATER);
    removeQuestion(before, 'q1', LATER);
    addQuestion(before, 'Second?', LATER);
    expect(before).toEqual(copy);
  });

  it('are carried by a backup, with the figure chosen for each', async () => {
    const reports = browserReportStore();
    await reports.clear();
    let state = addQuestion(addQuestion(fresh(), 'Did absences go up?', LATER), 'Why?', LATER);
    state = setQuestionMetric(state, 'q2', null, LATER);
    await reports.put(state);
    const text = JSON.stringify(await makeBackup(memoryStore(), NOW, reports));
    await reports.clear();
    await restoreBackup(memoryStore(), parseBackup(text), reports, NOW);
    expect(questionsOf(await reports.get(state.id))).toEqual([
      { id: 'q1', text: 'Did absences go up?' },
      { id: 'q2', text: 'Why?', metric: null },
    ]);
  });
});

describe('report store', () => {
  const store = browserReportStore();
  beforeEach(() => store.clear());

  it('saves, lists newest first, removes and clears', async () => {
    const older = { ...emptyReport('it-tickets', 'Help desk', NOW), scheme: 'cds' };
    const newer = { ...emptyReport('budget', 'FY27', NOW + 1000), settings: { yearStartMonth: 1 } };
    await store.put(older);
    await store.put(newer);

    expect((await store.list()).map((s) => s.id)).toEqual(['budget|fy27', 'it-tickets|help desk']);
    expect((await store.get('it-tickets|help desk'))?.scheme).toBe('cds');
    await store.remove('budget|fy27');
    expect(await store.list()).toHaveLength(1);
    await store.clear();
    expect(await store.list()).toEqual([]);
  });
});
