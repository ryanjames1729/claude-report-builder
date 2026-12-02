import { useContext, useEffect, useState } from 'react';
import type { WrittenFact } from '../../engine/facts';
import type { Period } from '../../engine/periods';
import type { BlockOf } from '../../templates/schema';
import { EditableText, EditsContext } from '../EditableText';

interface FactsProps {
  block: BlockOf<'facts'>;
  /** The sentences the drafter wrote for this period. */
  written: WrittenFact[];
  period: Period;
}

/**
 * Sentences written from the numbers. Each can be reworded or removed, and the user can
 * add their own. A removed sentence can be brought back.
 */
export function Facts({ block, written, period }: FactsProps) {
  const { editable, texts, setText, clearText } = useContext(EditsContext);
  const [adding, setAdding] = useState(false);
  const idOf = (index: number) => `fact:${block.id}:${index}`;
  const extraPrefix = `fact:${block.id}:own:`;

  const automatic = block.items.map((_, index) => {
    const id = idOf(index);
    const auto = written.find((fact) => fact.index === index)?.text ?? '';
    const edit = texts[id];
    return { id, auto, removed: edit?.text === '', shown: edit ? edit.text !== '' : auto !== '' };
  });
  const extras = Object.keys(texts)
    .filter((id) => id.startsWith(extraPrefix) && texts[id].text !== '')
    .sort((a, b) => Number(a.slice(extraPrefix.length)) - Number(b.slice(extraPrefix.length)));
  const nextExtra = `${extraPrefix}${Math.max(-1, ...Object.keys(texts).filter((id) => id.startsWith(extraPrefix)).map((id) => Number(id.slice(extraPrefix.length)))) + 1}`;
  const removed = automatic.filter((item) => item.removed);
  // Once the new sentence is saved it joins the list, and the blank line for typing it goes away.
  useEffect(() => setAdding(false), [extras.length]);
  const rows = [...automatic.filter((item) => item.shown), ...extras.map((id) => ({ id, auto: '' }))];

  return (
    <div className="facts" data-testid={`facts-${block.id}`}>
      <div className="facts-head">
        <EditableText id={`factsTitle:${block.id}`} auto={block.title} label="Section title" as="h3" />
        {editable && <span className="page-note screen-only">Written from the numbers</span>}
      </div>
      {rows.length > 0 || adding ? (
        <ol>
          {rows.map((row, i) => (
            <li key={row.id}>
              <b aria-hidden="true">{i + 1}</b>
              <EditableText id={row.id} auto={row.auto} label={`Sentence ${i + 1}`} multiline={false} />
              {editable && (
                <button
                  type="button"
                  className="fact-remove screen-only"
                  aria-label={`Remove sentence ${i + 1}`}
                  onClick={() => (row.auto === '' ? clearText(row.id) : setText(row.id, '', row.auto))}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
          {adding && (
            <li className="screen-only">
              <b aria-hidden="true">{rows.length + 1}</b>
              <EditableText id={nextExtra} auto="" label="New sentence" placeholder="Write a sentence, then click away." />
            </li>
          )}
        </ol>
      ) : (
        <p className="page-muted">Nothing stood out in {period.label}.</p>
      )}
      {editable && (
        <div className="facts-actions screen-only">
          <button type="button" onClick={() => setAdding(true)} disabled={adding}>
            Add a sentence
          </button>
          {removed.length > 0 && (
            <button type="button" onClick={() => removed.forEach((item) => clearText(item.id))}>
              Bring back {removed.length === 1 ? 'the removed sentence' : `${removed.length} removed sentences`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
