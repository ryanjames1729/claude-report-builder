import type { Metric } from '../templates/schema';
import type { Engine } from './evaluate';
import { fillText, periodAt } from './facts';
import { formatChange, formatValue } from './format';
import type { Period } from './periods';
import { isNegated, negates, words, type Word, stem } from './words';

/**
 * Answers to questions the person building a report has typed.
 *
 * Nothing here understands a question. A question is matched to one of the report's figures
 * by the words it shares with that figure's name, and the answer is that figure for the
 * period on the page, set against an earlier period where that is fair. The page shows which
 * figure an answer was drawn from, and the user can choose another.
 */

/** A question as it is saved with a report. */
export interface AskedQuestion {
  text: string;
  /**
   * The figure the user chose for it. Left out, the app matches one by the question's words.
   * Null means the user chose none and will write the answer.
   */
  metric?: string | null;
}

/** Which earlier period a figure is set against. */
export type Compare = 'previous' | 'yearEarlier';

/** A figure a question can be answered from. */
export interface Askable {
  /** The metric's key. */
  key: string;
  /** Its name as the page shows it: the tile's label when it has one. */
  label: string;
  /** Every wording it answers to in full: its names, and the template's `asks`. */
  phrases: Word[][];
  /** Its names alone. A name can match in part; an `asks` wording only in full. */
  names: Word[][];
  /** True for a share or a rate, written as a percent. */
  percent: boolean;
}

export interface Match {
  /** The figure the question's words fit best. Null when none fits. */
  metric: string | null;
  compare: Compare;
  /** True for a question one figure cannot answer: why something happened, what to do, or which group stands out. */
  write: boolean;
}

export interface Answer extends Match {
  /** The figure's name on the page. Null with no figure. */
  label: string | null;
  /** True when the user chose the figure, or chose none; false when the app matched it. */
  chosen: boolean;
  /** The answer, written from the numbers. Empty with no figure. */
  text: string;
}

/**
 * The figures a question can be answered from in this view: its key figures, then any other
 * metric the template gives `asks`. A helper metric that is never shown is not offered, and
 * neither is one that needs a column the file did not bring.
 */
export function askable(engine: Engine, period: Period): Askable[] {
  const view = engine.template.views[engine.viewKey];
  const scope = { engine, period };
  const has = (fields: string[] | undefined) => (fields ?? []).every((field) => engine.hasField(field));
  const found = new Map<string, Askable>();
  const add = (metric: Metric, tileLabel?: string) => {
    if (found.has(metric.key) || !engine.hasMetric(metric.key)) return;
    const labels = [...new Set([tileLabel, metric.label].filter((label): label is string => Boolean(label)))];
    const names = labels.map(words).filter((phrase) => phrase.length > 0);
    // A monthly average answers to the words of what it averages: "tickets" finds tickets per month.
    const averaged = metric.kind === 'perMonth' ? engine.template.metrics.find((m) => m.key === metric.metric) : undefined;
    const wordings = [...(metric.asks ?? []), ...(averaged ? [averaged.label, ...(averaged.asks ?? [])] : [])];
    const asks = wordings.map(words).filter((phrase) => phrase.length > 0);
    found.set(metric.key, { key: metric.key, label: labels[0], phrases: [...names, ...asks], names, percent: metric.format === 'percent' });
  };

  for (const block of view?.blocks ?? []) {
    if (block.kind !== 'keyFigures' || !has(block.needs) || (block.showWhen && engine.settings[block.showWhen] !== true)) continue;
    for (const figure of block.figures) {
      const metric = engine.template.metrics.find((m) => m.key === figure.metric);
      if (metric && has(figure.needs)) add(metric, (figure.label && fillText(figure.label, scope)) ?? undefined);
    }
  }
  for (const metric of engine.template.metrics) if (metric.asks) add(metric);
  return [...found.values()];
}

const YEAR_EARLIER = /\b(last|previous|prior) year\b|\byear[- ](ago|earlier|before)\b|\byear[- ](over|on)[- ]year\b|\byoy\b/;

/**
 * Questions one figure cannot answer, so the user writes the answer. Some ask for a reason or
 * a decision. Others ask which group stands out, or about each group, and an answer here is
 * one figure for the whole period.
 */
const NEEDS_WRITING = [
  /^\W*why\b/,
  /\bwhat (should|can|could|must|might) (we|i|you|they|the|our)\b/,
  /\bhow (should|can|could|might) (we|i|you|they|the|our)\b/,
  /\b(what|how) do (we|i) (do|fix|improve|reduce|raise|lower|increase|address|respond|stop|prevent|help)\b/,
  /\bwhat(['’]s| is| comes| happens)? next\b/,
  /\bnext steps?\b/,
  /\bwhat (needs|has) to\b/,
  /\bwhat (is|are|was|were) (the |a )?(cause|reason)s?\b/,
  /\bwhat (caused|explains|explained|drove|is behind|was behind|is driving)\b/,
  /^\W*(which|who|whose|whom)\b/,
  // "At least once" and "at most ten" are not about which group.
  /(?<!\bat )\b(most|least)\b/,
  /\b(highest|lowest|best|worst|biggest|largest|smallest|top|bottom)\b/,
  // "Per technician", but not "per month" or "per cent".
  /\bper (?!cent\b|month\b|week\b|day\b|quarter\b|year\b|student\b|entry\b)\w+/,
];

/** Counts the words of a phrase the question holds: how many, and how many exactly as written. */
function held(phrase: Word[], stems: Set<string>, exact: Set<string>, only?: (stem: string) => boolean) {
  let matched = 0;
  let asWritten = 0;
  for (const word of phrase) {
    if (!stems.has(word.stem) || (only && !only(word.stem))) continue;
    matched++;
    if (exact.has(word.text)) asWritten++;
  }
  return { matched, asWritten };
}

/** Words for the kind of number wanted. They say nothing about which figure, so one alone does not find a figure by its name. */
const MEASURES = new Set(['rate', 'percent', 'percentage', 'share', 'average', 'mean', 'median'].map(stem));
/** Words that ask for a share. A question with one is answered only from a figure written as a percent. */
const ASKS_FOR_SHARE = /\b(rate|rates|percent|percentage|proportion|share)\b|%/;

interface Candidate {
  key: string;
  score: number;
  /** The wording belongs to this figure alone: no other figure uses any of its words. */
  own: boolean;
  /** The wording holds the thing the question counts: the "days" of "how many days". */
  counted: boolean;
  /** How widely the wording's words are shared, 1 at the least. */
  shared: number;
}

/** Whether one candidate beats another. Earlier figures are offered first, and keep an exact tie. */
function beats(a: Candidate, b: Candidate): boolean {
  if (a.score !== b.score) return a.score > b.score;
  if (a.own !== b.own) return a.own;
  if (a.counted !== b.counted) return a.counted;
  return a.shared < b.shared;
}

/**
 * Finds the figure a question is about.
 *
 * A wording the question holds in full (every word of a figure's name or of one of its
 * `asks`) scores two for each word, so a longer wording beats a shorter one. Failing that,
 * a figure's name counts when the question holds at least half of its words, at one for each
 * of them that no other figure uses. A word written exactly as the question has it adds a
 * quarter, which settles "open" against "opened". No score is no match.
 *
 * Equal scores are settled in this order. A wording whose words belong to one figure alone
 * wins: in "how much of the budget is left?", "left" names one figure and "budget" is in the
 * names of four. Then a wording with the thing being counted in it: "how many days were
 * students absent?" is about days. Then the wording whose words fewer figures share. Then the
 * figure that comes first, and the key figures come first.
 *
 * Two kinds of question are held to a stricter match, because the wrong figure would be the
 * opposite of what was asked. A question with "no" or "not" in it is matched only to a wording
 * that has such a word too: otherwise "how many students have no follow-up?" is answered with
 * the students who have one. A question that asks for a rate or a percent is matched only to a
 * figure that is one: otherwise "what is the absence rate?" is answered with a count of days.
 */
export function matchQuestion(text: string, figures: Askable[]): Match {
  // "Did it go up or not?" is not a question about "not".
  const lower = text.toLowerCase().replace(/\bor not\b/g, ' ');
  const compare: Compare = YEAR_EARLIER.test(lower) ? 'yearEarlier' : 'previous';
  const write = NEEDS_WRITING.some((pattern) => pattern.test(lower));
  const negated = isNegated(lower);
  const wantsShare = ASKS_FOR_SHARE.test(lower);
  const asked = words(lower);
  const stems = new Set(asked.map((word) => word.stem));
  const exact = new Set(asked.map((word) => word.text));
  const counted = words(/\bhow (?:many|much)\b(.*)/.exec(lower)?.[1] ?? '')[0]?.stem;

  // How many figures use each word, in any of their wordings.
  const users = new Map<string, number>();
  for (const figure of figures) {
    for (const stem of new Set(figure.phrases.flat().map((word) => word.stem))) users.set(stem, (users.get(stem) ?? 0) + 1);
  }
  const telling = (stem: string) => users.get(stem) === 1 && !MEASURES.has(stem);
  const candidate = (key: string, score: number, phrase: Word[]): Candidate => ({
    key,
    score,
    own: phrase.every((word) => users.get(word.stem) === 1),
    counted: counted !== undefined && phrase.some((word) => word.stem === counted),
    shared: phrase.reduce((sum, word) => sum + (users.get(word.stem) ?? 1), 0) / phrase.length,
  });

  let best: Candidate | null = null;
  const offer = (next: Candidate) => {
    if (next.score > 0 && (best === null || beats(next, best))) best = next;
  };
  for (const figure of figures) {
    if (wantsShare && !figure.percent) continue;
    for (const phrase of figure.phrases) {
      if (negated && !phrase.some(negates)) continue;
      const { matched, asWritten } = held(phrase, stems, exact);
      if (matched === phrase.length) offer(candidate(figure.key, 2 * matched + 0.25 * asWritten, phrase));
    }
    for (const name of figure.names) {
      if (negated && !name.some(negates)) continue;
      // Half the name, so that one word of "Students with no absence" does not find it.
      if (held(name, stems, exact).matched * 2 < name.length) continue;
      const { matched, asWritten } = held(name, stems, exact, telling);
      if (matched > 0) offer(candidate(figure.key, matched + 0.25 * asWritten, name));
    }
  }
  return { metric: (best as Candidate | null)?.key ?? null, compare, write };
}

const DAY = 86_400_000;

/** Whole enough to set a total beside another period's. The same test the engine's `comparable` makes. */
function whole(engine: Engine, period: Period): boolean {
  const covered = engine.coverage(period);
  return covered !== null && covered.start === period.start && covered.end > period.end - DAY;
}

/** The typed-in numbers a metric rests on that nobody has typed yet, by the names of their settings. */
function waitingOn(engine: Engine, key: string, period: Period, seen = new Set<string>()): string[] {
  if (seen.has(key)) return [];
  seen.add(key);
  const metric = engine.template.metrics.find((m) => m.key === key);
  if (!metric) return [];
  if (metric.kind === 'entered' || metric.kind === 'setting') {
    const typed = engine.value(key, period).value !== null;
    const name = engine.template.settings.find((s) => s.key === metric.setting)?.label;
    const own = typed || !name ? [] : [name];
    return metric.kind === 'entered' && metric.times !== undefined ? [...own, ...waitingOn(engine, metric.times, period, seen)] : own;
  }
  const parts =
    metric.kind === 'ratio'
      ? [metric.numerator, metric.denominator]
      : metric.kind === 'difference'
        ? [metric.of, metric.minus]
        : metric.kind === 'perMonth' || metric.kind === 'groupsMeeting'
          ? [metric.metric]
          : [];
  return [...new Set(parts.flatMap((part) => waitingOn(engine, part, period, seen)))];
}

/**
 * Writes the answer: the figure for the period, and how it stands against the earlier one.
 * It makes the same tests as the tiles, so it cannot say more than they do: a total for part
 * of a period is not called up or down on a whole one, and a period the data does not reach
 * is not quoted.
 */
export function writeAnswer(figure: Pick<Askable, 'key' | 'label'>, compare: Compare, engine: Engine, period: Period): string {
  const metric = engine.template.metrics.find((m) => m.key === figure.key);
  if (!metric) return '';
  const now = engine.covers(period, figure.key) ? engine.value(figure.key, period).value : null;
  const lead = engine.undated ? figure.label : `${figure.label} in ${period.label}`;

  if (now === null) {
    const waiting = waitingOn(engine, figure.key, period);
    if (waiting.length > 0) {
      return `${lead}: no figure yet. It needs ${waiting.map((name) => `“${name}”`).join(' and ')} typed in under Change targets and rules.`;
    }
    return `${lead}: no figure. There was nothing to measure${engine.undated ? '' : ' in this period'}.`;
  }

  const head = `${lead}: ${formatValue(metric, now)}`;
  if (engine.undated) {
    const reason = engine.datedByFile ? 'This report counts every row in the file' : 'This file has no dates';
    return `${head}. ${reason}, so there is no earlier period to compare with.`;
  }

  const other = periodAt({ engine, period }, compare);
  if (!engine.covers(other, figure.key)) return `${head}. The data does not reach ${other.label}, so there is no earlier figure to compare with.`;
  if (!engine.comparable(figure.key, period, other)) {
    return whole(engine, period)
      ? `${head}. The data covers only part of ${other.label}, so the two totals are not compared.`
      : `${head}. That is a total for part of ${period.label} only, so it is not compared with ${other.label}.`;
  }
  const before = engine.value(figure.key, other).value;
  const change = formatChange(metric, now, before);
  if (before === null || change === null) return `${head}. There is no figure for ${other.label} to compare with.`;
  if (change.direction === 'same') return `${head}, the same as in ${other.label}.`;
  return `${head}, ${change.direction} from ${formatValue(metric, before)} in ${other.label} (${change.text}).`;
}

/**
 * Answers one question for a period. The user's own choice of figure stands while the report
 * still has that figure; otherwise the question's words decide.
 */
export function answerQuestion(question: AskedQuestion, engine: Engine, period: Period): Answer {
  const figures = askable(engine, period);
  const matched = matchQuestion(question.text, figures);
  if (question.metric === null) return { ...matched, metric: null, label: null, chosen: true, text: '' };
  const picked = question.metric !== undefined ? figures.find((figure) => figure.key === question.metric) : undefined;
  const figure = picked ?? figures.find((candidate) => candidate.key === matched.metric);
  if (!figure) return { ...matched, metric: null, label: null, chosen: false, text: '' };
  return { ...matched, metric: figure.key, label: figure.label, chosen: picked !== undefined, text: writeAnswer(figure, matched.compare, engine, period) };
}
