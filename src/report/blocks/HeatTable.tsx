import type { Engine } from '../../engine/evaluate';
import { fillText, periodAt } from '../../engine/facts';
import { formatValue } from '../../engine/format';
import { subPeriods, trailing, type Period } from '../../engine/periods';
import type { BlockOf } from '../../templates/schema';

// How strongly a cell is tinted, from the smallest values to the largest. The tint stops
// well short of the full colour so the number on top stays easy to read.
const TINTS = [8, 16, 24, 32, 42, 55];

function passes(value: number, op: 'lt' | 'lte' | 'gt' | 'gte', limit: number): boolean {
  return op === 'lt' ? value < limit : op === 'lte' ? value <= limit : op === 'gt' ? value > limit : value >= limit;
}

/**
 * One row per group and one shaded column per period: darker cells are larger. Every cell
 * carries its number, so the shading only helps the eye find the busy ones.
 */
export function HeatTable({ block, engine, period }: { block: BlockOf<'heatTable'>; engine: Engine; period: Period }) {
  const scope = { engine, period };
  const metric = engine.template.metrics.find((m) => m.key === block.metric)!;
  const periods = ('trailing' in block.range
    ? trailing(period, block.range.trailing, engine.yearStart)
    : subPeriods(period, block.range.each, engine.yearStart)
  ).filter((p) => engine.covers(p));
  const groups = engine
    .breakdown(block.metric, period, block.by)
    .slice(0, block.limit)
    .map((g) => g.name);
  const grid = periods.map((p) => engine.breakdown(block.metric, p, block.by, { groups }).map((g) => g.result.value));
  const max = Math.max(0, ...grid.flat().map((v) => v ?? 0));
  const extras = block.columns.map((column) => {
    const when = periodAt(scope, column.at);
    return {
      column,
      metric: engine.template.metrics.find((m) => m.key === column.metric)!,
      label: fillText(column.label, scope) ?? column.label,
      values: engine.covers(when) ? engine.breakdown(column.metric, when, block.by, { groups }).map((g) => g.result.value) : groups.map(() => null),
    };
  });

  const tint = (value: number | null) => {
    if (!value || max === 0) return undefined;
    const step = TINTS[Math.min(TINTS.length - 1, Math.ceil((value / max) * TINTS.length) - 1)];
    return { background: `color-mix(in oklab, var(--series-1) ${step}%, var(--page))` };
  };

  return (
    <div className="table-scroll">
      <table className="data-table heat-table">
        <thead>
          <tr>
            <th scope="col">{block.rowLabel}</th>
            {periods.map((p) => {
              const covered = engine.coverage(p)!;
              return (
                <th key={p.start} scope="col">
                  {p.shortLabel}
                  {!covered.complete && p.grain !== 'month' && p.grain !== 'day' && <span className="heat-part"> ({covered.shortLabel})</span>}
                </th>
              );
            })}
            {extras.map((extra, i) => (
              <th key={i} scope="col">
                {extra.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((name, row) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {periods.map((p, column) => (
                <td key={p.start} className="heat-cell" style={tint(grid[column][row])}>
                  {formatValue(metric, grid[column][row])}
                </td>
              ))}
              {extras.map((extra, i) => {
                const value = extra.values[row];
                const flagged = extra.column.flag && value !== null && passes(value, extra.column.flag.op, extra.column.flag.value);
                return (
                  <td key={i}>
                    {flagged ? (
                      <span className="flag">
                        {formatValue(extra.metric, value)} · {extra.column.flag!.word}
                      </span>
                    ) : (
                      formatValue(extra.metric, value)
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
