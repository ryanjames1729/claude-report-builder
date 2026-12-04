import { BLANK_GROUP, type Engine } from '../../engine/evaluate';
import { fillText, periodAt } from '../../engine/facts';
import { allOf } from '../../engine/filter';
import { formatValue } from '../../engine/format';
import { trailing, type Period } from '../../engine/periods';
import type { BlockOf, Filter } from '../../templates/schema';

interface BlockProps<K extends 'table' | 'crossTable' | 'periodTable'> {
  block: BlockOf<K>;
  engine: Engine;
  period: Period;
}

function passes(value: number, op: 'lt' | 'lte' | 'gt' | 'gte', limit: number): boolean {
  return op === 'lt' ? value < limit : op === 'lte' ? value <= limit : op === 'gt' ? value > limit : value >= limit;
}

/**
 * Names in reading order: names with no number first, then the rest by their numbers. Grades
 * then run K, 1, 2 … 12, or Kindergarten, Grade 1, Grade 2 … Grade 12.
 */
export function byName(a: string, b: string): number {
  const [x, y] = [/\d/.test(a), /\d/.test(b)];
  if (x !== y) return x ? 1 : -1;
  return a.localeCompare(b, 'en', { numeric: true });
}

/** One row per group, one column per metric. Rows follow the first column, largest first, unless the block asks for name order. */
export function BreakdownTable({ block, engine, period }: BlockProps<'table'>) {
  const scope = { engine, period };
  // A column that waits on a number nobody has typed in is left out until it is there.
  const shown = block.columns.filter(
    (column) => engine.hasMetric(column.metric) && (!column.needsValue || engine.value(column.needsValue, period).value !== null),
  );
  const first = shown[0] ?? block.columns[0];
  const groups =
    block.groups ??
    engine
      .breakdown(first.metric, periodAt(scope, first.at), block.by)
      .slice(0, block.limit)
      .map((g) => g.name);
  if (!block.groups && block.order === 'name') groups.sort(byName);
  const columns = shown.map((column) => {
    const metric = engine.template.metrics.find((m) => m.key === column.metric)!;
    const when = periodAt(scope, column.at);
    // A period the data does not reach shows as blank, not as a column of zeros.
    const values = engine.covers(when, column.metric)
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

/** A scorecard: one row per period, oldest first, one column per metric. With `by`, a row per period and group. */
export function PeriodTable({ block, engine, period }: BlockProps<'periodTable'>) {
  const scope = { engine, period };
  const periods = trailing(period, block.range.trailing, engine.yearStart).filter((p) => engine.covers(p));
  const groups = block.by
    ? engine
        .breakdown(block.columns[0].metric, period, block.by)
        .map((g) => g.name)
        .filter((name) => name !== BLANK_GROUP)
    : [undefined];
  // A column whose metric needs a field the file lacks is left off, not shown as a row of dashes.
  const columns = block.columns
    .filter((column) => engine.hasMetric(column.metric))
    .map((column) => ({
      column,
      metric: engine.template.metrics.find((m) => m.key === column.metric)!,
      label: fillText(column.label, scope) ?? column.label,
    }));

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{block.rowLabel}</th>
            {block.by && <th scope="col" className="is-text">{block.byLabel ?? ''}</th>}
            {block.showMonths && <th scope="col" className="is-text">Months</th>}
            {columns.map((c, i) => (
              <th key={i} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.flatMap((p) => {
            const covered = engine.coverage(p)!;
            return groups.map((group) => (
              <tr key={`${p.start}-${group ?? ''}`} className={group === groups[0] && block.by ? 'is-group-start' : undefined}>
                <th scope="row">{p.shortLabel}</th>
                {block.by && <td className="is-text">{group}</td>}
                {block.showMonths && <td className="is-text">{covered.complete ? covered.shortLabel : `${covered.shortLabel} only`}</td>}
                {columns.map((c, i) => {
                  const value = engine.value(c.column.metric, p, group === undefined ? undefined : eq(block.by!, group)).value;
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
            ));
          })}
        </tbody>
      </table>
    </div>
  );
}
