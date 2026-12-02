import { exampleOf, missingRequired, type MappedRows, type Mapping } from '../data/mapping';
import type { ParsedTable } from '../data/parse';
import type { Template, TemplateField } from '../templates/schema';
import { count, listOf, showCell } from './format';
import { Icon } from './Icon';

const TYPE_WORDS: Record<TemplateField['type'], string> = {
  text: 'text',
  number: 'a number',
  date: 'a date',
  datetime: 'a date and time',
  list: 'a list',
};

interface ColumnMatchingProps {
  template: Template;
  table: ParsedTable;
  mapping: Mapping;
  mapped: MappedRows;
  onChange: (mapping: Mapping) => void;
}

/** One row per field the report needs: which column of the file feeds it. */
export function ColumnMatching({ template, table, mapping, mapped, onChange }: ColumnMatchingProps) {
  const required = template.fields.filter((field) => field.required);
  const missing = missingRequired(template.fields, mapping);
  const usedColumns = new Set(Object.values(mapping).filter((index): index is number => index !== null));
  const unused = table.columns.filter((_, index) => !usedColumns.has(index));

  function choose(field: TemplateField, value: string) {
    const column = value === '' ? null : Number(value);
    const next: Mapping = { ...mapping };
    // A column feeds one field. Choosing it here takes it from wherever it was.
    if (column !== null) {
      for (const key of Object.keys(next)) if (next[key] === column) next[key] = null;
    }
    next[field.key] = column;
    onChange(next);
  }

  return (
    <section className="card" aria-labelledby="match-heading">
      <div className="row spread">
        <h2 id="match-heading">Match the columns</h2>
        {missing.length === 0 ? (
          <span className="status status-good" data-testid="match-summary">
            <Icon name="check" small />
            {required.length} of {required.length} required columns matched
          </span>
        ) : (
          <span className="status status-bad" data-testid="match-summary">
            <Icon name="alert" small />
            {missing.length === 1 ? '1 required column still needs' : `${missing.length} required columns still need`} a
            match
          </span>
        )}
      </div>

      <div className="match" role="table" aria-label="Column matching">
        <div className="match-row match-head" role="row">
          <span role="columnheader">The report needs</span>
          <span role="columnheader">Your column</span>
          <span role="columnheader">Example</span>
          <span role="columnheader">Status</span>
        </div>
        {template.fields.map((field) => {
          const column = mapping[field.key] ?? null;
          const issue = mapped.issues[field.key];
          const example = column === null ? '' : showCell(exampleOf(table, column));
          return (
            <div className="match-row" role="row" key={field.key} data-field={field.key}>
              <span role="cell">
                <strong>{field.label}</strong>{' '}
                {field.mergeKey && <span className="tag">Matches rows</span>}{' '}
                {!field.required && <span className="tag">Optional</span>}
                {field.help && <span className="muted small match-help">{field.help}</span>}
              </span>
              <span role="cell">
                <select
                  aria-label={`Column for ${field.label}`}
                  value={column === null ? '' : String(column)}
                  onChange={(event) => choose(field, event.target.value)}
                >
                  <option value="">{field.required ? 'Choose a column' : 'Not used'}</option>
                  {table.columns.map((name, index) => (
                    <option key={index} value={index}>
                      {name}
                    </option>
                  ))}
                </select>
              </span>
              <code role="cell" title={example}>
                {example}
              </code>
              <span role="cell">
                {column !== null && issue && issue.unreadable > 0 ? (
                  <span className="status status-bad">
                    <Icon name="alert" small />
                    Check
                  </span>
                ) : column !== null ? (
                  <span className="status status-good">
                    <Icon name="check" small />
                    Matched
                  </span>
                ) : field.required ? (
                  <span className="status status-bad">
                    <Icon name="alert" small />
                    Needed
                  </span>
                ) : (
                  <span className="muted small">Not used</span>
                )}
              </span>
              {issue && issue.unreadable > 0 && (
                <p className="match-issue small" role="note">
                  <Icon name="alert" small />
                  <span>
                    {count(issue.unreadable)} of {count(issue.filled)} values could not be read as {TYPE_WORDS[field.type]}
                    , for example “{issue.example}”. They will be left blank.
                  </span>
                </p>
              )}
            </div>
          );
        })}
      </div>

      {unused.length > 0 && (
        <p className="muted small" data-testid="unused-columns">
          {unused.length === 1 ? 'One other column' : `The other ${unused.length} columns`}
          {unused.length > 1 ? ', including ' : ', '}
          {listOf(unused.slice(0, 3))}
          {unused.length === 1 ? ', is' : ', are'} not needed by this report and will not be saved.
        </p>
      )}
    </section>
  );
}
