import { BLANK_GROUP, type Engine } from '../../engine/evaluate';
import { fillText, periodAt } from '../../engine/facts';
import { allOf } from '../../engine/filter';
import { formatValue } from '../../engine/format';
import type { Period } from '../../engine/periods';
import type { BlockOf, Filter } from '../../templates/schema';

interface BlockProps<K extends 'table' | 'crossTable'> {
  block: BlockOf<K>;
  engine: Engine;
  period: Period;
}

function passes(value: number, op: 'lt' | 'lte' | 'gt' | 'gte', limit: number): boolean {
  return op === 'lt' ? value < limit : op === 'lte' ? value <= limit : op === 'gt' ? value > limit : value >= limit;
}

/** One row per group, one column per metric. Rows follow the first column, largest first. */
export function BreakdownTable({ block, engine, period }: BlockProps<'table'>) {
  const scope = { engine, period };
  const first = block.columns[0];
  const groups = engine
    .breakdown(first.metric, periodAt(scope, first.at), block.by)
    .slice(0, block.limit)
    .map((g) => g.name);
  const columns = block.columns.map((column) => {
    const metric = engine.template.metrics.find((m) => m.key === column.metric)!;
    const when = periodAt(scope, column.at);
    // A period the data does not reach shows as blank, not as a column of zeros.
    const values = engine.covers(when)
      ? engine.breakdown(column.metric, when, block.by, { groups }).map((g) => g.result.value)
      : groups.map(() => null);
    return { column, metric, values, label: fillText(column.label, scope) ?? metric.label };
  });

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{block.rowLabel}</th>
            {columns.map((c, i) => (
              <th key={i} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((name, row) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {columns.map((c, i) => {
                const value = c.values[row];
                const flagged = c.column.flag && value !== null && passes(value, c.column.flag.op, c.column.flag.value);
                return (
                  <td key={i}>
                    {flagged ? (
                      <span className="flag">
                        {formatValue(c.metric, value)} · {c.column.flag!.word}
                      </span>
                    ) : (
                      formatValue(c.metric, value)
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const eq = (field: string, name: string): Filter =>
  name === BLANK_GROUP ? { field, op: 'isEmpty' } : { field, op: 'eq', value: name };

/** One metric counted by two fields at once, with a total column. */
export function CrossTable({ block, engine, period }: BlockProps<'crossTable'>) {
  const metric = engine.template.metrics.find((m) => m.key === block.metric)!;
  // Rows that come from a banded field keep the bands' own order, empty bands included.
  const banded = engine.template.derived.find((d) => d.key === block.rows && d.kind === 'bucket');
  const rowNames = banded?.kind === 'bucket' ? banded.labels : engine.breakdown(block.metric, period, block.rows).map((g) => g.name);
  const allColumns = engine.breakdown(block.metric, period, block.columns);
  const shown = allColumns.slice(0, block.maxColumns).map((g) => g.name);
  const hasOthers = allColumns.length > shown.length;
  const cell = (where: Filter | undefined) => engine.value(block.metric, period, where).value ?? 0;

  const rows = rowNames.map((name) => {
    const rowFilter = eq(block.rows, name);
    const cells = shown.map((column) => cell(allOf(rowFilter, eq(block.columns, column))));
    const total = cell(rowFilter);
    return { name, cells, others: total - cells.reduce((a, b) => a + b, 0), total };
  });
  const totals = shown.map((column) => cell(eq(block.columns, column)));
  const grand = cell(undefined);

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{block.rowLabel}</th>
            {shown.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
            {hasOthers && <th scope="col">Others</th>}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              {row.cells.map((value, i) => (
                <td key={i}>{formatValue(metric, value)}</td>
              ))}
              {hasOthers && <td>{formatValue(metric, row.others)}</td>}
              <td>{formatValue(metric, row.total)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {totals.map((value, i) => (
              <td key={i}>{formatValue(metric, value)}</td>
            ))}
            {hasOthers && <td>{formatValue(metric, grand - totals.reduce((a, b) => a + b, 0))}</td>}
            <td>{formatValue(metric, grand)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
