import { describe, expect, it } from 'vitest';
import { mergeRows } from '../src/data/merge';

const keys = ['id', 'status', 'closed'];

describe('mergeRows', () => {
  it('starts a dataset from the first file', () => {
    const result = mergeRows(null, { fieldKeys: keys, rows: [['A', 'New', null], ['B', 'Closed', 5]] }, 'id');
    expect(result.rows).toHaveLength(2);
    expect(result.summary).toMatchObject({ mode: 'new', incoming: 2, added: 2, updated: 0, unchanged: 0, before: 0, after: 2 });
  });

  it('adds new rows, updates changed ones and leaves the rest alone', () => {
    const existing = { fieldKeys: keys, rows: [['A', 'New', null], ['B', 'Closed', 5], ['C', 'New', null]] };
    const incoming = { fieldKeys: keys, rows: [['B', 'Closed', 5], ['C', 'Closed', 9], ['D', 'New', null]] };
    const result = mergeRows(existing, incoming, 'id');

    expect(result.summary).toMatchObject({ mode: 'merged', incoming: 3, added: 1, updated: 1, unchanged: 1, before: 3, after: 4 });
    expect(result.rows).toEqual([['A', 'New', null], ['B', 'Closed', 5], ['C', 'Closed', 9], ['D', 'New', null]]);
  });

  it('does not change the rows it was given', () => {
    const existing = { fieldKeys: keys, rows: [['A', 'New', null]] };
    mergeRows(existing, { fieldKeys: keys, rows: [['A', 'Closed', 3]] }, 'id');
    expect(existing.rows).toEqual([['A', 'New', null]]);
  });

  it('skips rows with no key and lets the last repeat in a file win', () => {
    const incoming = { fieldKeys: keys, rows: [['A', 'New', null], [null, 'New', null], ['  ', 'New', null], ['A', 'Closed', 7]] };
    const result = mergeRows(null, incoming, 'id');
    expect(result.rows).toEqual([['A', 'Closed', 7]]);
    expect(result.summary).toMatchObject({ added: 1, skipped: 2, repeated: 1, after: 1 });
  });

  it('only touches the fields the file brought, in whatever order it brought them', () => {
    const existing = { fieldKeys: ['id', 'status', 'topic'], rows: [['A', 'New', 'Printing']] };
    const incoming = { fieldKeys: ['status', 'id', 'priority'], rows: [['Closed', 'A', 'High'], ['New', 'B', 'Low']] };
    const result = mergeRows(existing, incoming, 'id');

    expect(result.fieldKeys).toEqual(['id', 'status', 'topic', 'priority']);
    expect(result.rows).toEqual([['A', 'Closed', 'Printing', 'High'], ['B', 'New', null, 'Low']]);
    expect(result.summary).toMatchObject({ added: 1, updated: 1, unchanged: 0 });
  });

  it('treats a list with the same items as unchanged', () => {
    const existing = { fieldKeys: ['id', 'tags'], rows: [['A', ['print', 'av']]] };
    const result = mergeRows(existing, { fieldKeys: ['id', 'tags'], rows: [['A', ['print', 'av']]] }, 'id');
    expect(result.summary).toMatchObject({ unchanged: 1, updated: 0 });
  });

  it('matches keys as text, so 101 and "101" are the same row', () => {
    const existing = { fieldKeys: ['id', 'n'], rows: [['101', 1]] };
    const result = mergeRows(existing, { fieldKeys: ['id', 'n'], rows: [[101, 2]] }, 'id');
    expect(result.summary).toMatchObject({ added: 0, updated: 1, after: 1 });
  });

  it('replaces the rows when there is no key to match on', () => {
    const existing = { fieldKeys: ['date', 'category'], rows: [[1, 'a'], [2, 'b']] };
    const result = mergeRows(existing, { fieldKeys: ['date', 'category'], rows: [[3, 'c']] }, null);
    expect(result.rows).toEqual([[3, 'c']]);
    expect(result.summary).toMatchObject({ mode: 'replaced', before: 2, after: 1 });
  });

  it('replaces the rows when the file did not bring the key column', () => {
    const existing = { fieldKeys: ['id', 'status'], rows: [['A', 'New']] };
    const result = mergeRows(existing, { fieldKeys: ['status'], rows: [['Closed']] }, 'id');
    expect(result.summary.mode).toBe('replaced');
    expect(result.fieldKeys).toEqual(['status']);
  });
});
