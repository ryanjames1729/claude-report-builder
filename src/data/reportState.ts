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

/** True when the state holds nothing the user would miss. */
export function isPristine(state: ReportState): boolean {
  const anyText = Object.values(state.views).some((periods) => Object.keys(periods ?? {}).length > 0);
  return !anyText && Object.keys(state.settings).length === 0 && state.scheme === undefined;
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
