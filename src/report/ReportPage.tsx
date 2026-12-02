import type { ReactNode } from 'react';
import type { Engine } from '../engine/evaluate';
import { fillText, periodAt, type TextScope } from '../engine/facts';
import { formatDay, formatValue } from '../engine/format';
import { subPeriods, trailing, type Period } from '../engine/periods';
import { VIEW_LABELS, type Block, type BlockOf } from '../templates/schema';
import { BarsChart, ColumnsAndLineChart, ColumnsChart, LinesChart, type PeriodLabel, type Series } from './blocks/Chart';
import { BreakdownTable, CrossTable } from './blocks/DataTable';
import { Facts } from './blocks/Facts';
import { KpiTiles } from './blocks/KpiTiles';

const SERIES_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--cat-3)', 'var(--cat-5)'];
const INK = 'var(--page-ink)';

type TimeBlock = BlockOf<'columns'> | BlockOf<'lines'> | BlockOf<'columnsAndLine'>;

function periodsFor(block: TimeBlock, engine: Engine, period: Period): Period[] {
  return 'trailing' in block.range
    ? trailing(period, block.range.trailing, engine.yearStart)
    : subPeriods(period, block.range.each, engine.yearStart);
}

function seriesFor(engine: Engine, periods: Period[], scope: TextScope, metric: string, label: string, color: string): Series {
  return {
    label: fillText(label, scope) ?? label,
    color,
    // A period the data does not reach has no value, rather than a zero.
    values: engine.series(metric, periods).map((result, i) => (engine.covers(periods[i]) ? result.value : null)),
  };
}

const labels = (periods: Period[]): PeriodLabel[] => periods.map((p) => ({ short: p.shortLabel, long: p.label }));

interface Numbering {
  figure: number;
  table: number;
}

function Figure({ kind, number, caption, children }: { kind: 'Fig.' | 'Table'; number: number; caption: string; children: ReactNode }) {
  return (
    <figure className="page-figure">
      <figcaption>
        <i>
          {kind} {number}
        </i>{' '}
        · {caption}
      </figcaption>
      {children}
    </figure>
  );
}

function renderBlock(block: Block, engine: Engine, period: Period, numbering: Numbering): ReactNode {
  const scope: TextScope = { engine, period };
  const metricOf = (key: string) => engine.template.metrics.find((m) => m.key === key)!;
  const half = 'width' in block && block.width === 'half';
  const caption = 'caption' in block ? (fillText(block.caption, scope) ?? block.caption) : '';

  switch (block.kind) {
    case 'section':
      return (
        <div className="page-section">
          <h2>{fillText(block.title, scope) ?? block.title}</h2>
          {block.note && <span className="page-muted">{fillText(block.note, scope)}</span>}
        </div>
      );
    case 'keyFigures':
      return <KpiTiles block={block} engine={engine} period={period} />;
    case 'columns': {
      const periods = periodsFor(block, engine, period);
      const metric = metricOf(block.series[0].metric);
      return (
        <Figure kind="Fig." number={++numbering.figure} caption={caption}>
          <ColumnsChart
            caption={caption}
            periods={labels(periods)}
            series={block.series.map((s, i) => seriesFor(engine, periods, scope, s.metric, s.label, SERIES_COLORS[i]))}
            format={(v) => formatValue(metric, v)}
            half={half}
          />
        </Figure>
      );
    }
    case 'lines': {
      const periods = periodsFor(block, engine, period);
      const metric = metricOf(block.series[0].metric);
      // One line alone is drawn in ink; colour is for telling two or more apart.
      const single = block.series.length === 1;
      return (
        <Figure kind="Fig." number={++numbering.figure} caption={caption}>
          <LinesChart
            caption={caption}
            periods={labels(periods)}
            series={block.series.map((s, i) => seriesFor(engine, periods, scope, s.metric, s.label, single ? INK : SERIES_COLORS[i]))}
            format={(v) => formatValue(metric, v)}
            percent={metric.format === 'percent'}
            half={half}
          />
        </Figure>
      );
    }
    case 'columnsAndLine': {
      const periods = periodsFor(block, engine, period);
      const metric = metricOf(block.columns.metric);
      return (
        <Figure kind="Fig." number={++numbering.figure} caption={caption}>
          <ColumnsAndLineChart
            caption={caption}
            periods={labels(periods)}
            columns={seriesFor(engine, periods, scope, block.columns.metric, block.columns.label, SERIES_COLORS[0])}
            line={seriesFor(engine, periods, scope, block.line.metric, block.line.label, INK)}
            format={(v) => formatValue(metric, v)}
            half={half}
          />
        </Figure>
      );
    }
    case 'bars': {
      const metric = metricOf(block.metric);
      const groups = engine.breakdown(block.metric, period, block.by).slice(0, block.limit);
      const wanted = block.compare ? periodAt(scope, block.compare) : undefined;
      const other = wanted && engine.covers(wanted) ? wanted : undefined;
      const compared = other ? engine.breakdown(block.metric, other, block.by, { groups: groups.map((g) => g.name) }) : undefined;
      return (
        <Figure kind="Fig." number={++numbering.figure} caption={caption}>
          <BarsChart
            caption={caption}
            rows={groups.map((g, i) => ({ name: g.name, value: g.result.value, compare: compared?.[i].result.value }))}
            format={(v) => formatValue(metric, v)}
            color={SERIES_COLORS[0]}
            currentLabel={period.name}
            compareLabel={other?.name}
            half={half}
          />
        </Figure>
      );
    }
    case 'table':
      return (
        <Figure kind="Table" number={++numbering.table} caption={caption}>
          <BreakdownTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'crossTable':
      return (
        <Figure kind="Table" number={++numbering.table} caption={caption}>
          <CrossTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'facts':
      return <Facts block={block} engine={engine} period={period} />;
    case 'narrative':
      // Written sections arrive with editing.
      return null;
  }
}

/** Puts neighbouring half-width blocks side by side. */
function intoRows(blocks: Block[]): Block[][] {
  const rows: Block[][] = [];
  for (const block of blocks) {
    const isHalf = 'width' in block && block.width === 'half';
    const open = rows[rows.length - 1];
    const openIsHalf = open && open.length === 1 && 'width' in open[0] && open[0].width === 'half';
    if (isHalf && openIsHalf) open.push(block);
    else rows.push([block]);
  }
  return rows;
}

interface ReportPageProps {
  engine: Engine;
  period: Period;
}

/** The report itself: the page that is shown, printed and exported. */
export function ReportPage({ engine, period }: ReportPageProps) {
  const view = engine.template.views[engine.viewKey]!;
  const scope: TextScope = { engine, period };
  const numbering: Numbering = { figure: 0, table: 0 };
  const standfirst = view.standfirst ? fillText(view.standfirst, scope) : null;
  const partial = engine.isPartial(period);

  return (
    <article className="report-page" data-testid="report-page">
      <header className="page-head">
        {view.kicker && <span className="page-kicker">{fillText(view.kicker, scope) ?? view.kicker}</span>}
        <h1>{fillText(view.title, scope) ?? `${engine.template.name}: ${period.label}`}</h1>
        {standfirst && <p className="page-standfirst">{standfirst}</p>}
        {partial && (
          <p className="page-muted" data-testid="partial-note">
            {period.label} is not over yet. These figures run through {formatDay(engine.asOf)} and will change.
          </p>
        )}
      </header>

      {view.blocks.length === 0 && (
        <p className="page-muted" data-testid="empty-view">
          The {VIEW_LABELS[engine.viewKey].toLowerCase()} layout for {engine.template.name} has not been built yet.
        </p>
      )}

      {intoRows(view.blocks).map((row) => {
        const rendered = row.map((block) => ({ block, node: renderBlock(block, engine, period, numbering) }));
        if (rendered.every((r) => r.node === null)) return null;
        return (
          <div key={row[0].id} className={row.length === 2 ? 'page-row page-row-two' : 'page-row'}>
            {rendered.map((r) => (
              <div key={r.block.id} className="page-block" data-block={r.block.id}>
                {r.node}
              </div>
            ))}
          </div>
        );
      })}

      {view.notes.length > 0 && (
        <footer className="page-notes">
          {view.notes.map((note, i) => (
            <p key={i}>{fillText(note, scope) ?? note}</p>
          ))}
        </footer>
      )}
    </article>
  );
}
