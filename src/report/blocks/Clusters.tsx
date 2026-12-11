import type { Engine } from '../../engine/evaluate';
import { fillText } from '../../engine/facts';
import { matches } from '../../engine/filter';
import { formatCount, formatDay } from '../../engine/format';
import type { Period } from '../../engine/periods';
import type { BlockOf } from '../../templates/schema';

interface ClustersProps {
  block: BlockOf<'clusters'>;
  engine: Engine;
  period: Period;
}

/**
 * The clusters in a period, one to a row, earliest first: what the rows share, how many there
 * are, and the first and last day. A cluster is shown whole, so one that began the month before
 * has its own first day, not the first of this month. With none, it says so in words.
 */
export function ClustersTable({ block, engine, period }: ClustersProps) {
  const metric = engine.template.metrics.find((m) => m.key === block.metric);
  const by = metric?.kind === 'clusters' ? metric.by : [];
  const nameOf = (key: string) =>
    engine.template.derived.find((d) => d.key === key)?.label ?? engine.template.fields.find((f) => f.key === key)?.label ?? key;
  const clusters = engine.clusters(block.metric, period);
  // A column that tests a field the file did not bring would read "0 of 4" for every cluster.
  const also = block.also && (block.also.needs ?? []).every((field) => engine.hasField(field)) ? block.also : undefined;

  if (clusters.length === 0) {
    return (
      <p className="page-muted clusters-none" data-testid={`none-${block.id}`}>
        {fillText(block.empty, { engine, period }) ?? block.empty}
      </p>
    );
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            {by.map((key, i) => (
              <th key={key} scope="col" className={i > 0 ? 'is-text' : undefined}>
                {nameOf(key)}
              </th>
            ))}
            <th scope="col">{block.countLabel}</th>
            <th scope="col">First</th>
            <th scope="col">Last</th>
            {also && <th scope="col">{also.label}</th>}
          </tr>
        </thead>
        <tbody>
          {clusters.map((cluster, at) => (
            <tr key={at} data-cluster={cluster.groups.join(' · ')}>
              {cluster.groups.map((name, i) => (i === 0 ? <th key={i} scope="row">{name}</th> : <td key={i} className="is-text">{name}</td>))}
              <td>{formatCount(cluster.rows.length)}</td>
              <td>{formatDay(cluster.first)}</td>
              <td>{formatDay(cluster.last)}</td>
              {also && (
                <td>
                  {formatCount(cluster.rows.filter((row) => matches(also.where, row, engine.settings)).length)} of {formatCount(cluster.rows.length)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
