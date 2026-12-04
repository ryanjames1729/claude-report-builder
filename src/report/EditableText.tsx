import { createContext, useContext, useRef, type KeyboardEvent } from 'react';
import type { TextEdit } from '../data/reportState';

/** The text edits for the report on screen, and how to change them. */
export interface Edits {
  /** False for a page that is only being shown, such as an export. */
  editable: boolean;
  texts: Record<string, TextEdit>;
  setText(id: string, text: string, auto: string): void;
  clearText(id: string): void;
}

export const EditsContext = createContext<Edits>({ editable: false, texts: {}, setText: () => {}, clearText: () => {} });

interface EditableTextProps {
  /** Which text this is, such as "title" or "caption:volume". */
  id: string;
  /** What the page would say on its own. Empty for text only the user writes. */
  auto: string;
  /** Read to screen-reader users: "Headline", "Caption of figure 1". */
  label: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  className?: string;
  /** Allow line breaks. */
  multiline?: boolean;
  /** Shown, on screen only, while the text is empty. */
  placeholder?: string;
  /** Lay the wrapper out inline, for text inside a line. */
  inline?: boolean;
}

/**
 * A piece of report text the user can click and retype. An edit is marked on screen and
 * can be reset. If the automatic text changes after an edit, because new data arrived or
 * a setting moved, the page says so and offers the new wording. None of the marks print.
 */
export function EditableText({ id, auto, label, as: Tag = 'span', className, multiline = false, placeholder, inline = false }: EditableTextProps) {
  const { editable, texts, setText, clearText } = useContext(EditsContext);
  const element = useRef<HTMLElement>(null);
  const edit = texts[id];
  const value = edit ? edit.text : auto;
  const stale = edit !== undefined && auto !== '' && edit.auto !== auto;
  // The edit was made to an automatic sentence that the numbers no longer write at all.
  const orphaned = edit !== undefined && auto === '' && edit.auto !== '' && edit.text !== '';
  const Wrapper = inline ? 'span' : 'div';

  // On a page that is only being shown, text is plain and anything empty is left out.
  if (!editable) {
    if (value === '') return null;
    return (
      <Wrapper className={inline ? 'editable editable-inline' : 'editable'}>
        <Tag className={[className, multiline ? 'editable-multiline' : ''].filter(Boolean).join(' ') || undefined}>{value}</Tag>
      </Wrapper>
    );
  }

  function commit() {
    const raw = element.current?.innerText ?? '';
    const next = multiline ? raw.replace(/\n{3,}/g, '\n\n').trim() : raw.replace(/\s+/g, ' ').trim();
    if (next === value) {
      // Put back exactly what is stored, in case only spacing was typed.
      if (element.current && element.current.innerText !== value) element.current.innerText = value;
      return;
    }
    // An emptied automatic text goes back to automatic; only user-written text may be empty.
    if (next === '' && auto !== '') clearText(id);
    else setText(id, next, auto);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.currentTarget.innerText = value;
      event.currentTarget.blur();
    } else if (event.key === 'Enter' && !multiline) {
      event.preventDefault();
      event.currentTarget.blur();
    }
  }

  const props = {
    // The element keeps its own role (a heading stays a heading); being editable is announced on top of that.
    contentEditable: 'plaintext-only' as const,
    suppressContentEditableWarning: true,
    'aria-description': `${label}. Editable.`,
    'data-placeholder': placeholder,
    spellCheck: true,
    onBlur: commit,
    onKeyDown,
  };

  return (
    <Wrapper className={inline ? 'editable editable-inline' : 'editable'} data-edit={id} data-edited={edit ? 'true' : undefined}>
      <Tag
        // React leaves an edited element's text alone unless its key changes, so the key carries the text.
        key={value}
        ref={element as never}
        className={[className, 'editable-text', multiline ? 'editable-multiline' : ''].filter(Boolean).join(' ')}
        {...props}
      >
        {value}
      </Tag>
      {edit && !stale && !orphaned && (
        <span className="edit-mark screen-only">
          Edited
          {auto !== '' && (
            <button type="button" onClick={() => clearText(id)} aria-label={`Reset ${label.toLowerCase()} to the automatic text`}>
              Reset to auto
            </button>
          )}
        </span>
      )}
      {orphaned && (
        <span className="edit-stale screen-only" role="status">
          <span>The report no longer writes this from the numbers, so any figures in it may be out of date.</span>
          <span className="edit-stale-actions">
            <button type="button" onClick={() => clearText(id)}>
              Remove it
            </button>
            <button type="button" onClick={() => setText(id, edit.text, '')}>
              Keep mine
            </button>
          </span>
        </span>
      )}
      {stale && (
        <span className="edit-stale screen-only" role="status">
          <span>
            The numbers behind this changed after you edited it. It would now read: <q>{auto}</q>
          </span>
          <span className="edit-stale-actions">
            <button type="button" onClick={() => clearText(id)}>
              Use the new text
            </button>
            <button type="button" onClick={() => setText(id, edit.text, auto)}>
              Keep mine
            </button>
          </span>
        </span>
      )}
    </Wrapper>
  );
}
