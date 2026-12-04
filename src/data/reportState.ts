import type { ViewKey } from '../templates/schema';
import { openDatabase, REPORTS } from './store';

/**
 * What the user has changed about a report: settings, colour scheme, and text.
 *
 * It belongs to a report type and a dataset *name*, not a dataset id, so that data which
 * was deleted picks its report edits back up when the file is added again under the same
 * name. It holds no rows from the data. For data held for the session only it is never
 * written to browser storage (see useReportState).
 */
export interface ReportState {
  /** `${templateId}|${dataset name, lower case}` */
  id: string;
  templateId: string;
  datasetName: string;
  /** Setting values that differ from the template's defaults. They apply to every period. */
  settings: Record<string, unknown>;
  /** The colour scheme, when the user has chosen one. */
  scheme?: string;
  /** Text edits, by view and then by period start. */
  views: Partial<Record<ViewKey, Record<string, PeriodEdits>>>;
  /** Questions the user wants the report to answer. They apply to every period and every view. */
  questions?: ReportQuestion[];
  /** Where the user last was, for "Pick up where you left off". */
  last?: { view: ViewKey; periodStart: number; periodLabel: string };
  updatedAt: number;
}

export interface TextEdit {
  /** What the user wrote. An empty string means they removed the text. */
  text: string;
  /** The automatic text at the moment they edited it, to notice when the numbers have moved since. */
  auto: string;
}

export interface PeriodEdits {
  texts: Record<string, TextEdit>;
}

/** A question the user typed for the report to answer. */
export interface ReportQuestion {
  /** Stays the same when the question is reworded, so its answers stay with it. */
  id: string;
  text: string;
  /**
   * The figure the user chose to answer it from. Left out, the app matches one by the
   * question's words. Null means none: the user writes the answer.
   */
  metric?: string | null;
}

/** The most questions a report holds. More than this and the section crowds out the report. */
export const MAX_QUESTIONS = 8;
/** The longest a question may be. */
export const MAX_QUESTION_LENGTH = 200;

/** The ids of the two texts a question has in each period: the answer drafted from the numbers, and the one the user writes. */
export const answerTextId = (questionId: string) => `answer:${questionId}`;
export const ownAnswerTextId = (questionId: string) => `answerOwn:${questionId}`;

export function reportId(templateId: string, datasetName: string): string {
  return `${templateId}|${datasetName.trim().toLowerCase()}`;
}

export function emptyReport(templateId: string, datasetName: string, now: number): ReportState {
  return { id: reportId(templateId, datasetName), templateId, datasetName, settings: {}, views: {}, updatedAt: now };
}

export function textsFor(state: ReportState, view: ViewKey, periodStart: number): Record<string, TextEdit> {
  return state.views[view]?.[String(periodStart)]?.texts ?? {};
}

function withTexts(state: ReportState, view: ViewKey, periodStart: number, texts: Record<string, TextEdit>, now: number): ReportState {
  const periods = { ...(state.views[view] ?? {}) };
  if (Object.keys(texts).length === 0) delete periods[String(periodStart)];
  else periods[String(periodStart)] = { texts };
  return { ...state, views: { ...state.views, [view]: periods }, updatedAt: now };
}

/** Records an edit. Writing back the automatic text removes the edit instead. */
export function setText(state: ReportState, view: ViewKey, periodStart: number, id: string, text: string, auto: string, now: number): ReportState {
  const texts = { ...textsFor(state, view, periodStart) };
  if (text === auto) delete texts[id];
  else texts[id] = { text, auto };
  return withTexts(state, view, periodStart, texts, now);
}

export function clearText(state: ReportState, view: ViewKey, periodStart: number, id: string, now: number): ReportState {
  const texts = { ...textsFor(state, view, periodStart) };
  delete texts[id];
  return withTexts(state, view, periodStart, texts, now);
}

export function clearAllTexts(state: ReportState, view: ViewKey, periodStart: number, now: number): ReportState {
  return withTexts(state, view, periodStart, {}, now);
}

/** Sets a setting. Setting it back to the template's default removes the override. */
export function setSetting(state: ReportState, key: string, value: unknown, defaultValue: unknown, now: number): ReportState {
  const settings = { ...state.settings };
  if (JSON.stringify(value) === JSON.stringify(defaultValue)) delete settings[key];
  else settings[key] = value;
  return { ...state, settings, updatedAt: now };
}

export function setScheme(state: ReportState, scheme: string | undefined, now: number): ReportState {
  const next = { ...state, updatedAt: now };
  if (scheme === undefined) delete next.scheme;
  else next.scheme = scheme;
  return next;
}

export function questionsOf(state: ReportState | undefined): ReportQuestion[] {
  return state?.questions ?? [];
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION_LENGTH);

function withQuestions(state: ReportState, questions: ReportQuestion[], now: number): ReportState {
  const next: ReportState = { ...state, updatedAt: now };
  if (questions.length === 0) delete next.questions;
  else next.questions = questions;
  return next;
}

/** Adds a question at the end. Nothing changes for an empty question, or once the report is full. */
export function addQuestion(state: ReportState, text: string, now: number): ReportState {
  const questions = questionsOf(state);
  const wording = tidy(text);
  if (wording === '' || questions.length >= MAX_QUESTIONS) return state;
  const taken = questions.map((question) => Number(question.id.slice(1))).filter(Number.isFinite);
  return withQuestions(state, [...questions, { id: `q${Math.max(0, ...taken) + 1}`, text: wording }], now);
}

/** Rewords a question. Its chosen figure and its answers stay with it. An empty rewording is ignored. */
export function setQuestionText(state: ReportState, id: string, text: string, now: number): ReportState {
  const wording = tidy(text);
  const questions = questionsOf(state);
  const current = questions.find((question) => question.id === id);
  if (!current || wording === '' || wording === current.text) return state;
  return withQuestions(state, questions.map((question) => (question.id === id ? { ...question, text: wording } : question)), now);
}

/** Sets the figure a question is answered from: a metric, null for none, or undefined to let the app match one. */
export function setQuestionMetric(state: ReportState, id: string, metric: string | null | undefined, now: number): ReportState {
  const questions = questionsOf(state);
  if (!questions.some((question) => question.id === id)) return state;
  return withQuestions(
    state,
    questions.map((question) => {
      if (question.id !== id) return question;
      const next = { ...question };
      if (metric === undefined) delete next.metric;
      else next.metric = metric;
      return next;
    }),
    now,
  );
}

/** Removes a question, and with it every answer reworded or written for it, in every period and view. */
export function removeQuestion(state: ReportState, id: string, now: number): ReportState {
  const questions = questionsOf(state);
  if (!questions.some((question) => question.id === id)) return state;
  const gone = new Set([answerTextId(id), ownAnswerTextId(id)]);
  const views: ReportState['views'] = {};
  for (const [view, periods] of Object.entries(state.views) as [ViewKey, Record<string, PeriodEdits>][]) {
    const kept: Record<string, PeriodEdits> = {};
    for (const [start, edits] of Object.entries(periods ?? {})) {
      const texts = Object.fromEntries(Object.entries(edits.texts).filter(([textId]) => !gone.has(textId)));
      if (Object.keys(texts).length > 0) kept[start] = { ...edits, texts };
    }
    views[view] = kept;
  }
  return withQuestions({ ...state, views }, questions.filter((question) => question.id !== id), now);
}

/** True when the state holds nothing the user would miss. */
export function isPristine(state: ReportState): boolean {
  const anyText = Object.values(state.views).some((periods) => Object.keys(periods ?? {}).length > 0);
  return !anyText && Object.keys(state.settings).length === 0 && state.scheme === undefined && questionsOf(state).length === 0;
}

export interface ReportStore {
  get(id: string): Promise<ReportState | undefined>;
  list(): Promise<ReportState[]>;
  put(state: ReportState): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

/** Report edits kept in this browser's storage, beside the datasets. */
export function browserReportStore(): ReportStore {
  return {
    async get(id) {
      return (await openDatabase()).get(REPORTS, id);
    },
    async list() {
      const all: ReportState[] = await (await openDatabase()).getAll(REPORTS);
      return all.sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async put(state) {
      await (await openDatabase()).put(REPORTS, state);
    },
    async remove(id) {
      await (await openDatabase()).delete(REPORTS, id);
    },
    async clear() {
      await (await openDatabase()).clear(REPORTS);
    },
  };
}
