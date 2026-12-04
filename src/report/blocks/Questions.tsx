import { useContext } from 'react';
import { answerTextId, ownAnswerTextId, type ReportQuestion } from '../../data/reportState';
import type { Engine } from '../../engine/evaluate';
import type { Period } from '../../engine/periods';
import type { Drafter } from '../drafter';
import { EditableText, EditsContext } from '../EditableText';

interface QuestionsProps {
  questions: ReportQuestion[];
  engine: Engine;
  period: Period;
  drafter: Drafter;
}

/**
 * The questions the user typed, each with its answer. An answer drafted from the numbers can
 * be reworded like any other text. A question the numbers cannot answer on their own (why,
 * what to do, or which group) has a box for the user's own answer, with the figure that fits it
 * above when there is one, and is left off the finished page until they write one. Any other
 * question with no figure and no choice made is not on the page at all: the Review rail asks
 * the user to pick a figure or to write the answer.
 */
export function Questions({ questions, engine, period, drafter }: QuestionsProps) {
  const { editable, texts } = useContext(EditsContext);

  const items = questions
    .map((question) => {
      const answer = drafter.answer(question, engine, period);
      const drafted = texts[answerTextId(question.id)];
      const written = (texts[ownAnswerTextId(question.id)]?.text ?? '').trim() !== '';
      // The user writes the answer when the numbers cannot give it, or when they chose to answer with no figure.
      const toWrite = answer.write || (answer.metric === null && answer.chosen);
      // A reworded answer outlives its figure until the user removes it, so it still counts as text to show.
      const hasDraft = answer.text !== '' || (drafted !== undefined && drafted.text !== '');
      return { question, answer, toWrite, hasDraft, written, answered: toWrite ? written : hasDraft };
    })
    .filter((item) => item.hasDraft || item.toWrite);

  const shown = editable ? items : items.filter((item) => item.answered);
  if (shown.length === 0) return null;
  const nothingAnswered = !items.some((item) => item.answered);

  return (
    // Printing straight from Review leaves out what the finished page would leave out.
    <section className={nothingAnswered ? 'questions screen-only' : 'questions'} data-testid="questions">
      <div className="page-section">
        <EditableText id="questionsTitle" auto="Questions this report answers" label="Section title" as="h2" />
      </div>
      {shown.map(({ question, answer, toWrite, hasDraft, answered }) => (
        <div key={question.id} className={answered ? 'question' : 'question screen-only'} data-question={question.id}>
          <div className="facts-head">
            <h3>{question.text}</h3>
            {editable && <span className="page-note screen-only">{toWrite ? 'Yours to write' : 'Written from the numbers'}</span>}
          </div>
          {hasDraft && <EditableText id={answerTextId(question.id)} auto={answer.text} label={`Answer to: ${question.text}`} as="p" className="question-answer" />}
          {toWrite && (
            <EditableText
              id={ownAnswerTextId(question.id)}
              auto=""
              label={`Your answer to: ${question.text}`}
              as="p"
              className="question-own"
              multiline
              placeholder={
                hasDraft ? 'The numbers cannot answer this on their own. Click to write your answer.' : 'Click to write your answer.'
              }
            />
          )}
        </div>
      ))}
    </section>
  );
}
