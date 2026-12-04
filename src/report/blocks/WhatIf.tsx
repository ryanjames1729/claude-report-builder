import type { Engine } from '../../engine/evaluate';
import { formatValue } from '../../engine/format';
import type { Period } from '../../engine/periods';
import type { BlockOf } from '../../templates/schema';

/** The numbers in a list setting, smallest first: "10", "10.5%" and "12" give 10, 10.5 and 12. */
export function numbersIn(list: unknown): number[] {
  if (!Array.isArray(list)) return [];
  const found = new Set<number>();
  for (const item of list) {
    const text = String(item).replace(/[%,\s]/g, '');
    const value = Number(text);
    if (text !== '' && Number.isFinite(value) && value >= 0) found.add(value);
  }
  return [...found].sort((a, b) => a - b);
}

export interface WhatIfRow {
  /** The rate of loss, as a share: 0.1 for 10%. */
  rate: number;
  /** True for the rate the data itself points to. */
  fromData: boolean;
  lost: number;
  /** What is left after the loss, plus each number added. */
  cells: { add: number; value: number; meets: boolean }[];
}

/**
 * The grid behind a what-if block: for each rate of loss and each number added, the base less
 * the loss plus the number added. A cell meets the target when the whole number shown reaches it.
 */
export function whatIfRows(base: number, rates: number[], adds: number[], fromData: number | null, target: number | null): WhatIfRow[] {
  const row = (rate: number, own: boolean): WhatIfRow => ({
    rate,
    fromData: own,
    lost: base * rate,
    cells: adds.map((add) => {
      const value = base - base * rate + add;
      return { add, value, meets: target !== null && Math.round(value) >= target };
    }),
  });
  return [...(fromData === null ? [] : [row(fromData, true)]), ...rates.map((percent) => row(percent / 100, false))];
}

const WHOLE = { format: 'number', decimals: 0 } as const;
const percent = (rate: number) => `${Number((rate * 100).toFixed(1))}%`;

interface WhatIfProps {
  block: BlockOf<'whatIf'>;
  engine: Engine;
  period: Period;
}

/** A planning grid: one row per rate of loss, one column per number added. */
export function WhatIfTable({ block, engine, period }: WhatIfProps) {
  const base = engine.value(block.base, period).value;
  const adds = numbersIn(engine.settings[block.adds]);
  if (base === null || adds.length === 0) return null;
  const target = block.target ? engine.value(block.target, period).value : null;
  const fromData = block.rate ? engine.value(block.rate, period).value : null;
  const rows = whatIfRows(base, numbersIn(engine.settings[block.rates]), adds, fromData, target);
  if (rows.length === 0) return null;

  return (
    <div className="table-scroll">
      <table className="data-table what-if">
        <thead>
          <tr>
            <th scope="col">{block.rowLabel}</th>
            <th scope="col">{block.lossLabel}</th>
            {adds.map((add) => (
              <th key={add} scope="col">
                {block.addLabel.replace('{n}', formatValue(WHOLE, add))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.fromData}:${row.rate}`} className={row.fromData ? 'is-from-data' : undefined}>
              <th scope="row">{row.fromData ? `${block.rateLabel} (${percent(row.rate)})` : percent(row.rate)}</th>
              <td>{formatValue(WHOLE, row.lost)}</td>
              {row.cells.map((cell) => (
                <td key={cell.add} className={cell.meets ? 'meets' : undefined} data-meets={cell.meets || undefined}>
                  {formatValue(WHOLE, cell.value)}
                  {cell.meets && <span className="visually-hidden"> (reaches the target)</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {target !== null && (
        <p className="page-muted what-if-key">
          <b className="what-if-swatch">Bold</b> reaches the target of {formatValue(WHOLE, target)}.
        </p>
      )}
    </div>
  );
}
