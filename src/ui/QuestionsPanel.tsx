import { useState, type FormEvent } from 'react';
import { MAX_QUESTION_LENGTH, MAX_QUESTIONS, type ReportQuestion } from '../data/reportState';
import type { Answer, Askable } from '../engine/questions';

/** The value of the menu's last choice: no figure, the user writes the answer. */
const NONE = '(none)';
/** The value of the menu's first choice: the app matches a figure from the question's words. */
const AUTO = '';

interface QuestionsPanelProps {
  questions: ReportQuestion[];
  /** The answer to each question for the period on the page, in the same order. */
  answers: Answer[];
  /** The figures a question can be answered from. */
  figures: Askable[];
  disabled: boolean;
  onAdd(text: string): void;
  onReword(id: string, text: string): void;
  /** A metric's key, null for "no figure", or undefined to go back to matching by the question's words. */
  onFigure(id: string, metric: string | null | undefined): void;
  onRemove(id: string): void;
}

/**
 * The Review rail's list of questions for the report to answer. Each shows the figure its
 * answer is drawn from, because a question is matched by its words and may be matched wrongly.
 */
export function QuestionsPanel({ questions, answers, figures, disabled, onAdd, onReword, onFigure, onRemove }: QuestionsPanelProps) {
  const [draft, setDraft] = useState('');
  const full = questions.length >= MAX_QUESTIONS;

  function add(event: FormEvent) {
    event.preventDefault();
    if (draft.trim() === '' || full) return;
    onAdd(draft);
    setDraft('');
  }

  return (
    <section className="rail-section" data-testid="questions-panel">
      <h2>Questions to answer</h2>
      <span className="muted small">
        Type a question and the report answers it under the summary, from the figure its words fit. They stay for every period.
      </span>

      {questions.length > 0 && (
        <ol className="asked">
          {questions.map((question, i) => {
            const answer = answers[i];
            const matched = figures.find((figure) => figure.key === answer?.metric);
            // A question that is the user's to write is on the page with a box, whether or not a figure fits it.
            const unanswered = answer !== undefined && answer.metric === null && !answer.chosen && !answer.write;
            return (
              <li key={question.id} data-asked={question.id}>
                <input
                  type="text"
                  // Shows the saved wording again after a rewording that was not kept, such as an empty one.
                  key={question.text}
                  aria-label={`Question ${i + 1}`}
                  defaultValue={question.text}
                  maxLength={MAX_QUESTION_LENGTH}
                  onBlur={(event) => {
                    if (event.target.value.trim() === '') event.target.value = question.text;
                    else onReword(question.id, event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') {
                      event.currentTarget.value = question.text;
                      event.currentTarget.blur();
                    }
                  }}
                />
                <label className="field">
                  Answered from
                  {/* The label read out says which question, and keeps the words that are on the screen. */}
                  <span className="visually-hidden">, question {i + 1}</span>
                  <select
                    value={question.metric === null ? NONE : answer?.chosen ? (answer.metric ?? AUTO) : AUTO}
                    onChange={(event) => onFigure(question.id, event.target.value === AUTO ? undefined : event.target.value === NONE ? null : event.target.value)}
                  >
                    <option value={AUTO}>
                      {answer?.chosen ? 'Match from the question’s words' : matched ? `${matched.label} (matched)` : 'No figure found'}
                    </option>
                    {figures.map((figure) => (
                      <option key={figure.key} value={figure.key}>
                        {figure.label}
                      </option>
                    ))}
                    <option value={NONE}>No figure: I will write the answer</option>
                  </select>
                </label>
                {unanswered && (
                  <span className="small asked-note" role="status" data-testid="no-figure">
                    No figure found for this question, so it is not on the page. Choose a figure, choose to write the answer, or reword it.
                  </span>
                )}
                {answer?.write && (
                  <span className="muted small" data-testid="yours-to-write">
                    {answer.metric !== null
                      ? 'The numbers cannot answer this on their own. The page gives the figure and a box for your answer.'
                      : 'The numbers cannot answer this, and no figure fits it. The page gives a box for your answer.'}
                  </span>
                )}
                <button type="button" className="link-button" onClick={() => onRemove(question.id)} aria-label={`Remove question ${i + 1}`}>
                  Remove
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {full ? (
        <span className="muted small" data-testid="questions-full">
          {MAX_QUESTIONS} questions is the most a report holds. Remove one to add another.
        </span>
      ) : (
        <form className="asked-new" onSubmit={add}>
          <input
            type="text"
            aria-label="New question"
            placeholder="Did it go up from last month?"
            value={draft}
            maxLength={MAX_QUESTION_LENGTH}
            disabled={disabled}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="btn btn-small" disabled={disabled || draft.trim() === ''}>
            Add question
          </button>
        </form>
      )}
    </section>
  );
}
