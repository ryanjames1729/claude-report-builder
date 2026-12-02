import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  browserReportStore, clearAllTexts, clearText, emptyReport, isPristine, reportId, setScheme, setSetting, setText, textsFor,
} from '../src/data/reportState';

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
