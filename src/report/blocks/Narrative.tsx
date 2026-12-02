import { useContext } from 'react';
import type { BlockOf } from '../../templates/schema';
import { EditableText, EditsContext } from '../EditableText';

/** A section the user writes. Its draft is whatever the drafter offers, which is nothing in this version. */
export function Narrative({ block, draft }: { block: BlockOf<'narrative'>; draft: string }) {
  const { editable, texts } = useContext(EditsContext);
  const written = texts[`narrative:${block.id}`]?.text ?? draft;
  // A section nobody wrote does not appear on the finished page.
  if (!editable && written.trim() === '') return null;
  return (
    <div className="narrative" data-testid={`narrative-${block.id}`}>
      <div className="facts-head">
        <EditableText id={`narrativeTitle:${block.id}`} auto={block.title} label="Section title" as="h3" />
        {editable && <span className="page-note screen-only">Yours to write</span>}
      </div>
      <EditableText
        id={`narrative:${block.id}`}
        auto={draft}
        label={block.title}
        as="p"
        className="narrative-text"
        multiline
        placeholder={block.prompt ?? 'Click to write this section.'}
      />
    </div>
  );
}
