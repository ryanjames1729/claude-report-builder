import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { periodOf } from '../src/engine/periods';
import { buildDraftInput, ruleDrafter } from '../src/report/drafter';
import { validateTemplate } from '../src/templates/schema';

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../templates/it-tickets.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;
const csv = readFileSync(new URL('../samples/tickets-sample-next.csv', import.meta.url), 'utf8');
const table = parseCsvText(csv);
const data = applyMapping(template.fields, autoMatch(template.fields, table.columns), table);
const engine = createEngine({ template, viewKey: 'monthly', data });
const march = periodOf('month', Date.UTC(2027, 2, 15));

describe('what a drafter is given', () => {
  const input = buildDraftInput(engine, march);

  it('is the figures and sentences the page already shows', () => {
    expect(input).toMatchObject({ report: 'IT Tickets', period: 'March 2027', comparedWith: 'February 2027' });
    expect(input.figures).toHaveLength(6);
    expect(input.figures[0]).toEqual({ label: 'Tickets opened', value: '77', change: '+1' });
    expect(input.figures[3]).toEqual({ label: 'First reply within 4 hours', value: '59.6%', change: '+21.6 pts' });
    expect(input.sentences[0]).toMatch(/^March was busier than February: 77 tickets came in/);
    expect(input.sentences.length).toBeGreaterThanOrEqual(4);
  });

  it('never includes a row of the data: no ticket IDs, subjects, people or email addresses', () => {
    // The contact's email address is not taken from the file at all.
    expect(data.fieldKeys.some((key) => /email/i.test(key))).toBe(false);
    const sent = JSON.stringify(input);
    const idAt = data.fieldKeys.indexOf('ticketId');
    const subjectAt = data.fieldKeys.indexOf('subject');
    const assignedAt = data.fieldKeys.indexOf('assignedTo');
    for (const row of data.rows) {
      for (const at of [idAt, subjectAt, assignedAt]) {
        const cell = row[at];
        if (typeof cell === 'string' && cell.length > 3) expect(sent.includes(cell), cell).toBe(false);
      }
    }
    expect(sent).not.toMatch(/@|#HD/);
  });
});

describe('the rule-based drafter', () => {
  it('writes the summary and sentences from the template, and leaves written sections to the user', () => {
    expect(ruleDrafter.text('{opened} opened in {period.name}', engine, march)).toBe('77 opened in March');
    const facts = template.views.monthly!.blocks.find((b) => b.kind === 'facts');
    const narrative = template.views.monthly!.blocks.find((b) => b.kind === 'narrative');
    if (facts?.kind !== 'facts' || narrative?.kind !== 'narrative') throw new Error('template changed');
    const sentences = ruleDrafter.sentences(facts.items, engine, march);
    expect(sentences[0]).toEqual({ index: 0, text: 'Accounts & passwords is the largest topic at 16 tickets, down from 19 in February.' });
    expect(ruleDrafter.narrative(narrative, buildDraftInput(engine, march))).toBe('');
  });
});
