import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../../src/data/mapping';
import { mergeRows } from '../../src/data/merge';
import { parseCsvText } from '../../src/data/parse';
import { createEngine } from '../../src/engine/evaluate';
import { periodOf, trailing } from '../../src/engine/periods';
import { validateTemplate } from '../../src/templates/schema';

/**
 * The whole path on the made-up sample export: read the file, match columns, build the
 * engine, ask for the report's numbers. The expected values were worked out separately,
 * in a short script that reads the CSV directly and shares no code with the app.
 */
const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../../templates/it-tickets.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;

function read(name: string) {
  const table = parseCsvText(readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8'));
  return applyMapping(template.fields, autoMatch(template.fields, table.columns), table);
}

const engine = createEngine({ template, viewKey: 'monthly', data: read('tickets-sample-next.csv') });
const march = periodOf('month', Date.UTC(2027, 2, 15));
const february = periodOf('month', Date.UTC(2027, 1, 15));

describe('IT Tickets on the sample export', () => {
  it('finds where the data ends', () => {
    expect(engine.asOf).toBe(Date.UTC(2027, 2, 31, 15, 4));
    expect(engine.period().label).toBe('March 2027');
    expect(engine.isPartial(march)).toBe(true);
    expect(engine.isPartial(february)).toBe(false);
  });

  it('matches the separately computed figures for March', () => {
    expect(engine.value('opened', march).value).toBe(77);
    expect(engine.value('resolved', march).value).toBe(74);
    expect(engine.value('openAtEnd', march).value).toBe(16);
    expect(engine.value('openNow', march).value).toBe(16);
    expect(engine.value('firstReplyOnTarget', march)).toMatchObject({ hits: 34, rows: 57 });
    expect(engine.value('resolvedOnTarget', march)).toMatchObject({ hits: 39, rows: 74 });
    expect(engine.value('medianHoursToResolve', march).value).toBeCloseTo(19.6167, 3);
  });

  it('matches them for February, the month before', () => {
    expect(engine.value('opened', february).value).toBe(76);
    expect(engine.value('resolved', february).value).toBe(76);
    expect(engine.value('openAtEnd', february).value).toBe(13);
    expect(engine.value('firstReplyOnTarget', february)).toMatchObject({ hits: 19, rows: 50 });
    expect(engine.value('resolvedOnTarget', february)).toMatchObject({ hits: 48, rows: 76 });
    expect(engine.value('medianHoursToResolve', february).value).toBeCloseTo(9.9083, 3);
  });

  it('sorts tickets into topics by the default rules', () => {
    const topics = Object.fromEntries(engine.breakdown('opened', march, 'topic').map((g) => [g.name, g.result.value]));
    expect(topics).toEqual({
      'Accounts & passwords': 16, 'Classroom AV & events': 11, 'Laptops & computers': 10, 'Printing & copiers': 10,
      Chromebooks: 8, 'Academic apps': 6, 'Network & Wi-Fi': 5, 'Phones & PA': 5, Other: 4, 'Admin & business apps': 2,
    });
    expect(engine.breakdown('opened', march, 'topic')[0].name).toBe('Accounts & passwords');
  });

  it('gives a thirteen-month series that adds up to the file', () => {
    const months = trailing(march, 13);
    const opened = engine.series('opened', months).map((r) => r.value ?? 0);
    expect(opened).toHaveLength(13);
    expect(opened[12]).toBe(77);
    // The export covers twelve months, so the oldest of thirteen has only its tail.
    expect(opened.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it('gives the same answers when the data arrived as two merged exports, and keeps what a rolling export drops', () => {
    const first = mergeRows(null, read('tickets-sample.csv'), 'ticketId');
    const merged = mergeRows(first, read('tickets-sample-next.csv'), 'ticketId');
    const viaMerge = createEngine({ template, viewKey: 'monthly', data: merged });
    for (const key of ['opened', 'resolved', 'firstReplyOnTarget', 'resolvedOnTarget', 'medianHoursToResolve']) {
      expect(viaMerge.value(key, march), key).toEqual(engine.value(key, march));
    }
    // The earlier export reaches further back, so the merged data has more history.
    expect(viaMerge.rows.length).toBe(1073);
    // One ticket opened in March 2026 was still open when it aged out of the twelve-month
    // export. The later file alone no longer knows about it; the merged data does.
    expect(engine.value('openAtEnd', march).value).toBe(16);
    expect(viaMerge.value('openAtEnd', march).value).toBe(17);
  });
});
