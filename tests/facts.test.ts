import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMapping, autoMatch } from '../src/data/mapping';
import { parseCsvText } from '../src/data/parse';
import { createEngine } from '../src/engine/evaluate';
import { fillText, writeFacts } from '../src/engine/facts';
import { formatChange, formatValue } from '../src/engine/format';
import { periodOf } from '../src/engine/periods';
import { validateTemplate } from '../src/templates/schema';

const loaded = validateTemplate(JSON.parse(readFileSync(new URL('../templates/it-tickets.json', import.meta.url), 'utf8')));
if (!loaded.ok) throw new Error(loaded.problems.join('; '));
const template = loaded.template;
const table = parseCsvText(readFileSync(new URL('../samples/tickets-sample-next.csv', import.meta.url), 'utf8'));
const data = applyMapping(template.fields, autoMatch(template.fields, table.columns), table);
const engine = createEngine({ template, viewKey: 'monthly', data });
const march = periodOf('month', Date.UTC(2027, 2, 15));
const scope = { engine, period: march };

describe('formatValue', () => {
  it('writes each kind of number the way a reader expects', () => {
    expect(formatValue({ format: 'number', decimals: 0 }, 3262)).toBe('3,262');
    expect(formatValue({ format: 'percent', decimals: 1 }, 0.7445)).toBe('74.5%');
    expect(formatValue({ format: 'percent', decimals: 0 }, 0)).toBe('0%');
    expect(formatValue({ format: 'hours', decimals: 1 }, 22.66)).toBe('22.7');
    expect(formatValue({ format: 'currency', decimals: 0 }, -1250)).toBe('−$1,250');
    expect(formatValue({ format: 'number', decimals: 0 }, null)).toBe('–');
  });
});

describe('formatChange', () => {
  const count = { format: 'number', decimals: 0, better: 'neither' } as const;
  const share = { format: 'percent', decimals: 1, better: 'up' } as const;
  const hours = { format: 'hours', decimals: 1, better: 'down' } as const;

  it('signs the change and gives it the right unit', () => {
    expect(formatChange(count, 282, 262)).toEqual({ text: '+20', direction: 'up', tone: 'neutral' });
    expect(formatChange(share, 0.745, 0.703)).toEqual({ text: '+4.2 pts', direction: 'up', tone: 'good' });
    expect(formatChange(hours, 22.7, 26)).toEqual({ text: '−3.3 h', direction: 'down', tone: 'good' });
    expect(formatChange(hours, 30, 26)).toMatchObject({ text: '+4.0 h', tone: 'bad' });
  });

  it('calls it no change when the printed values are the same', () => {
    expect(formatChange(share, 0.7449, 0.7451)).toEqual({ text: 'No change', direction: 'same', tone: 'neutral' });
  });

  it('has nothing to say when a side is missing', () => {
    expect(formatChange(count, 5, null)).toBeNull();
  });
});

describe('fillText', () => {
  it('fills metrics for this period, the one before and a year earlier', () => {
    expect(fillText('{opened} opened, {opened@previous} before, {resolved} closed', scope)).toBe('77 opened, 76 before, 74 closed');
    expect(fillText('{firstReplyOnTarget.hits} of {firstReplyOnTarget.rows} ({firstReplyOnTarget})', scope)).toBe('34 of 57 (59.6%)');
  });

  it('fills period names and settings', () => {
    expect(fillText('{period} | {period.name} | {previous.name} | {yearEarlier.short} | {yearEarlier}', scope)).toBe(
      'March 2027 | March | February | Mar ’26 | March 2026',
    );
    expect(fillText('within {setting.firstReplyTargetHours} hours, {template}, {rowCount} rows, through {asOf}', scope)).toBe(
      'within 4 hours, IT Tickets, 1,000 rows, through 31 March 2027',
    );
  });

  it('chooses its words by which way a metric moved', () => {
    expect(fillText('{trend:opened|up from|down from|level with} {opened@previous}', scope)).toBe('up from 76');
    expect(fillText('{trend:resolved|more|fewer|as many}', scope)).toBe('fewer');
  });

  it('gives nothing rather than a sentence with a hole in it', () => {
    expect(fillText('{nonsense} tickets', scope)).toBeNull();
    expect(fillText('{group} is largest', scope)).toBeNull();
    // Nothing was resolved in a month before the data starts, so there is no median to quote.
    const early = { engine, period: periodOf('month', Date.UTC(2025, 0, 15)) };
    expect(fillText('median {medianHoursToResolve}', early)).toBeNull();
    expect(fillText('no placeholders here', scope)).toBe('no placeholders here');
  });

  it('has no figure for a period the data does not reach, rather than a zero', () => {
    // The sample export starts in April 2026, so March 2026 is before the data.
    expect(engine.covers(periodOf('month', Date.UTC(2026, 2, 15)))).toBe(false);
    expect(fillText('{opened@yearEarlier} a year ago', scope)).toBeNull();
    expect(fillText('{opened@previous} the month before', scope)).toBe('76 the month before');
  });

  it('lets one placeholder sit inside the wording of another', () => {
    expect(fillText('{trend:openAtEnd|up from {openAtEnd@previous}|down from {openAtEnd@previous}|where it started}', scope)).toBe('up from 13');
    expect(fillText('{trend:opened|more than {nonsense}|fewer|same}', scope)).toBeNull();
  });
});

describe('writeFacts', () => {
  it('writes about the largest group, with its own numbers', () => {
    const [sentence] = writeFacts(
      [{ group: { by: 'topic', metric: 'opened', pick: 'highest', exclude: [] }, text: '{group}: {opened}, {trend:opened|up from|down from|same as} {opened@previous}' }],
      engine,
      march,
    );
    expect(sentence).toBe('Accounts & passwords: 16, down from 19');
  });

  it('skips excluded groups and groups that are too small to judge', () => {
    const lowest = (atLeast: number) =>
      writeFacts(
        [{ group: { by: 'topic', metric: 'opened', pick: 'lowest', exclude: ['Admin & business apps'], atLeast: { metric: 'opened', value: atLeast } }, text: '{group}' }],
        engine,
        march,
      );
    expect(lowest(1)).toEqual(['Other']); // 4 tickets; Admin & business apps (2) is excluded
    expect(lowest(5)).toEqual(['Phones & PA']); // of the topics with at least 5, the smallest
    expect(lowest(500)).toEqual([]);
  });

  it('leaves a sentence out when its test fails', () => {
    const items = [
      { when: { metric: 'opened', part: 'value', op: 'gt', value: 1000 }, text: 'never shown' },
      { when: { metric: 'opened', part: 'value', op: 'gt', value: 10 }, text: '{opened} is more than ten' },
    ] as const;
    expect(writeFacts([...items], engine, march)).toEqual(['77 is more than ten']);
  });

  it('writes the template\'s own patterns for the sample month', () => {
    const block = template.views.monthly!.blocks.find((b) => b.kind === 'facts');
    if (block?.kind !== 'facts') throw new Error('no facts block');
    const sentences = writeFacts(block.items, engine, march);
    expect(sentences[0]).toBe('Accounts & passwords is the largest topic at 16 tickets, down from 19 in February.');
    expect(sentences.length).toBeGreaterThanOrEqual(3);
    for (const sentence of sentences) expect(sentence).not.toMatch(/[{}]|null|undefined|NaN/);
  });

  it('writes the standfirst', () => {
    expect(fillText(template.views.monthly!.standfirst as string, scope)).toBe(
      'March was busier than February: 77 tickets came in, 74 were closed, and the open backlog ended at 16, up from 13.',
    );
  });
});
