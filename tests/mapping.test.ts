import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch, exampleOf, missingRequired, unusableRequired } from '../src/data/mapping';
import { validateTemplate, type Template } from '../src/templates/schema';

function template(name: string): Template {
  const result = validateTemplate(JSON.parse(readFileSync(new URL(`../templates/${name}`, import.meta.url), 'utf8')));
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.template;
}

const tickets = template('it-tickets.json');

// Column names as the help desk writes them, and as the workbook writes them.
const exportColumns = ['Ticket ID', 'Ticket Subject', 'Original Message', 'Assigned Agent Name', 'Ticket Status', 'Status Behaviour', 'Ticket Tags', 'Created At', 'Last Updated At', 'First Response Time (Minutes)', 'Last Closed At', 'Contact Email'];
const workbookColumns = ['Ticket ID', 'Subject', 'Created At', 'Resolved At', 'Status', 'Assigned Agent', 'Tags', 'First Response (min)', 'Last Closed At'];

describe('autoMatch', () => {
  it('matches the help desk export by its own column names', () => {
    const mapping = autoMatch(tickets.fields, exportColumns);
    expect(mapping.ticketId).toBe(0);
    expect(mapping.subject).toBe(1);
    expect(mapping.status).toBe(4);
    expect(mapping.closed).toBe(10);
    expect(mapping.firstReplyMinutes).toBe(9);
    // The contact's email is not a field of the report, so the column is never taken from the file.
    expect(Object.keys(mapping)).not.toContain('requesterEmail');
    expect(Object.values(mapping)).not.toContain(exportColumns.indexOf('Contact Email'));
    expect(missingRequired(tickets.fields, mapping)).toEqual([]);
  });

  it('matches the workbook too, and prefers "Last Closed At" over "Resolved At"', () => {
    const mapping = autoMatch(tickets.fields, workbookColumns);
    expect(mapping.subject).toBe(1);
    expect(mapping.closed).toBe(8);
    expect(mapping.assignedTo).toBe(5);
    expect(missingRequired(tickets.fields, mapping)).toEqual([]);
  });

  it('does not guess: a column that only contains the word is left unmatched', () => {
    const mapping = autoMatch(tickets.fields, ['Ticket ID', 'Status Behaviour', 'Subject line']);
    expect(mapping.status).toBeNull();
    expect(mapping.subject).toBeNull();
    expect(missingRequired(tickets.fields, mapping).map((f) => f.key)).toContain('status');
  });

  it('ignores case, spaces and punctuation, and uses a column once', () => {
    const mapping = autoMatch(tickets.fields, ['ticket_id', 'SUBJECT', 'created-at', 'Status', 'status']);
    expect(mapping.ticketId).toBe(0);
    expect(mapping.subject).toBe(1);
    expect(mapping.created).toBe(2);
    expect(mapping.status).toBe(3);
  });
});

describe('applyMapping', () => {
  const table = {
    columns: ['Ticket ID', 'Ticket Subject', 'Original Message', 'Created At', 'First Response Time (Minutes)', 'Ticket Tags'],
    rows: [
      ['#HD1', 'Projector', 'A long private message', '14 Mar 2027 09:12', '22.0', 'av'],
      ['#HD2', 'Printing', 'Another private message', 'not a date', 'n/a', null],
      ['#HD3', null, null, null, null, 'print, identity'],
    ],
  };
  const mapping = autoMatch(tickets.fields, table.columns);
  const mapped = applyMapping(tickets.fields, mapping, table);

  it('keeps only mapped fields, in template order, and leaves every other column behind', () => {
    expect(mapped.fieldKeys).toEqual(['ticketId', 'subject', 'created', 'firstReplyMinutes', 'tags']);
    expect(JSON.stringify(mapped.rows)).not.toContain('private message');
  });

  it('converts each value to its field type', () => {
    expect(mapped.rows[0]).toEqual(['#HD1', 'Projector', Date.UTC(2027, 2, 14, 9, 12), 22, ['av']]);
    expect(mapped.rows[2]).toEqual(['#HD3', null, null, null, ['print', 'identity']]);
  });

  it('counts what it could not read, with an example', () => {
    expect(mapped.issues.created).toEqual({ filled: 2, unreadable: 1, example: 'not a date' });
    expect(mapped.issues.firstReplyMinutes).toEqual({ filled: 2, unreadable: 1, example: 'n/a' });
    expect(mapped.issues.ticketId).toEqual({ filled: 3, unreadable: 0 });
  });

  it('treats a required field where nothing could be read as a wrong match', () => {
    // Some unreadable dates are messy data; a number field fed only text is the wrong column.
    expect(unusableRequired(tickets.fields, mapped)).toEqual([]);
    const wrong = applyMapping(tickets.fields, { ...mapping, firstReplyMinutes: 1 }, table);
    expect(unusableRequired(tickets.fields, wrong).map((f) => f.key)).toEqual(['firstReplyMinutes']);
  });

  it('finds an example value for a column', () => {
    expect(exampleOf(table, 5)).toBe('av');
    expect(exampleOf({ columns: ['a'], rows: [[null], [null]] }, 0)).toBeNull();
  });
});
