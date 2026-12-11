import type { ReactNode, Ref } from 'react';
import type { ReportQuestion } from '../data/reportState';
import type { Engine } from '../engine/evaluate';
import { fillText, periodAt, type TextScope } from '../engine/facts';
import { formatDay, formatValue } from '../engine/format';
import { subPeriods, trailing, type Period } from '../engine/periods';
import { standfirsts, VIEW_KEYS, viewLabel, type Block, type BlockOf, type Filter } from '../templates/schema';
import { BarsChart, ColumnsAndLineChart, ColumnsChart, LinesChart, type PeriodLabel, type Series } from './blocks/Chart';
import { ClustersTable } from './blocks/Clusters';
import { BreakdownTable, CrossTable, PeriodTable } from './blocks/DataTable';
import { HeatTable } from './blocks/HeatTable';
import { Facts } from './blocks/Facts';
import { KpiTiles } from './blocks/KpiTiles';
import { Narrative } from './blocks/Narrative';
import { Questions } from './blocks/Questions';
import { WhatIfTable } from './blocks/WhatIf';
import { buildDraftInput, ruleDrafter, type Drafter } from './drafter';
import { EditableText, EditsContext, type Edits } from './EditableText';
import { DEFAULT_SCHEME, schemeStyle, type Scheme } from './schemes';

const SERIES_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];
const INK = 'var(--page-ink)';

type TimeBlock = BlockOf<'columns'> | BlockOf<'lines'> | BlockOf<'columnsAndLine'>;

function periodsFor(block: TimeBlock, engine: Engine, period: Period): Period[] {
  return 'trailing' in block.range
    ? trailing(period, block.range.trailing, engine.yearStart)
    : subPeriods(period, block.range.each, engine.yearStart);
}

type SeriesSpec = { metric: string; label: string; where?: Filter };

function seriesFor(engine: Engine, periods: Period[], scope: TextScope, spec: SeriesSpec, color: string, textured = false): Series {
  return {
    label: fillText(spec.label, scope) ?? spec.label,
    color,
    textured,
    // A period the data does not reach has no value, rather than a zero.
    values: engine.series(spec.metric, periods, spec.where).map((result, i) => (engine.covers(periods[i], spec.metric) ? result.value : null)),
  };
}

/** Axis names for a run of periods. A part-period says which months it holds: "Q4 ’26 (Oct–Nov)". */
const labels = (engine: Engine, periods: Period[]): PeriodLabel[] =>
  periods.map((p) => {
    const covered = engine.coverage(p);
    const part = covered && !covered.complete && engine.grain !== 'month' && p.grain === engine.grain ? ` (${covered.shortLabel})` : '';
    return { short: p.shortLabel, long: `${p.label}${part}` };
  });


interface Numbering {
  figure: number;
  table: number;
}

function Figure({ id, kind, number, caption, children }: { id: string; kind: 'Fig.' | 'Table'; number: number; caption: string; children: ReactNode }) {
  return (
    <figure className="page-figure">
      <figcaption>
        <i>
          {kind} {number}
        </i>{' '}
        · <EditableText id={`caption:${id}`} auto={caption} label={`Caption of ${kind === 'Fig.' ? 'figure' : 'table'} ${number}`} inline />
      </figcaption>
      {children}
    </figure>
  );
}

interface Context {
  engine: Engine;
  period: Period;
  numbering: Numbering;
  drafter: Drafter;
  scheme: Scheme;
}

function renderBlock(block: Block, { engine, period, numbering, drafter, scheme }: Context): ReactNode {
  const scope: TextScope = { engine, period };
  const metricOf = (key: string) => engine.template.metrics.find((m) => m.key === key)!;
  const half = 'width' in block && block.width === 'half';
  const caption = 'caption' in block ? (fillText(block.caption, scope) ?? block.caption) : '';

  switch (block.kind) {
    case 'section':
      return (
        <div className="page-section">
          <EditableText id={`section:${block.id}`} auto={fillText(block.title, scope) ?? block.title} label="Section title" as="h2" />
          {block.note && <span className="page-muted">{fillText(block.note, scope)}</span>}
        </div>
      );
    case 'keyFigures':
      return <KpiTiles block={block} engine={engine} period={period} />;
    case 'columns': {
      const periods = periodsFor(block, engine, period);
      const metric = metricOf(block.series[0].metric);
      return (
        <Figure id={block.id} kind="Fig." number={++numbering.figure} caption={caption}>
          <ColumnsChart
            caption={caption}
            periods={labels(engine, periods)}
            series={block.series.map((s, i) => seriesFor(engine, periods, scope, s, SERIES_COLORS[i], scheme.texture && i % 2 === 1))}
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
        <Figure id={block.id} kind="Fig." number={++numbering.figure} caption={caption}>
          <LinesChart
            caption={caption}
            periods={labels(engine, periods)}
            series={block.series.map((s, i) => seriesFor(engine, periods, scope, s, single ? INK : SERIES_COLORS[i], scheme.texture && i % 2 === 1))}
            format={(v) => formatValue(metric, v)}
            percent={metric.format === 'percent'}
            zoom={block.zoom}
            half={half}
          />
        </Figure>
      );
    }
    case 'columnsAndLine': {
      const periods = periodsFor(block, engine, period);
      const metric = metricOf(block.columns.metric);
      return (
        <Figure id={block.id} kind="Fig." number={++numbering.figure} caption={caption}>
          <ColumnsAndLineChart
            caption={caption}
            periods={labels(engine, periods)}
            columns={seriesFor(engine, periods, scope, block.columns, SERIES_COLORS[0])}
            line={seriesFor(engine, periods, scope, block.line, INK)}
            format={(v) => formatValue(metric, v)}
            half={half}
          />
        </Figure>
      );
    }
    case 'bars': {
      const metric = metricOf(block.metric);
      const groups = engine.breakdown(block.metric, period, block.by, block.groups ? { groups: block.groups } : {}).slice(0, block.limit);
      const wanted = block.compare ? periodAt(scope, block.compare) : undefined;
      const other = wanted && engine.covers(wanted) ? wanted : undefined;
      const compared = other ? engine.breakdown(block.metric, other, block.by, { groups: groups.map((g) => g.name) }) : undefined;
      return (
        <Figure id={block.id} kind="Fig." number={++numbering.figure} caption={caption}>
          <BarsChart
            caption={caption}
            rows={groups.map((g, i) => ({ name: g.name, value: g.result.value, compare: compared?.[i].result.value }))}
            format={(v) => formatValue(metric, v)}
            color={SERIES_COLORS[0]}
            currentLabel={engine.undated ? engine.template.metrics.find((m) => m.key === block.metric)!.label : period.name}
            compareLabel={other?.name}
            half={half}
          />
        </Figure>
      );
    }
    case 'table':
      return (
        <Figure id={block.id} kind="Table" number={++numbering.table} caption={caption}>
          <BreakdownTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'periodTable':
      return (
        <Figure id={block.id} kind="Table" number={++numbering.table} caption={caption}>
          <PeriodTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'heatTable':
      return (
        <Figure id={block.id} kind="Table" number={++numbering.table} caption={caption}>
          <HeatTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'whatIf':
      return (
        <Figure id={block.id} kind="Table" number={++numbering.table} caption={caption}>
          <WhatIfTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'clusters':
      return (
        <Figure id={block.id} kind="Table" number={++numbering.table} caption={caption}>
          <ClustersTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'crossTable':
      return (
        <Figure id={block.id} kind="Table" number={++numbering.table} caption={caption}>
          <CrossTable block={block} engine={engine} period={period} />
        </Figure>
      );
    case 'facts':
      return <Facts block={block} written={drafter.sentences(block.items, engine, period)} period={period} />;
    case 'narrative':
      return <Narrative block={block} draft={drafter.narrative(block, buildDraftInput(engine, period))} />;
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

const NO_EDITS: Edits = { editable: false, texts: {}, setText: () => {}, clearText: () => {} };

interface ReportPageProps {
  engine: Engine;
  period: Period;
  scheme?: Scheme;
  /** The user's text edits and how to change them. Left out, the page is read-only. */
  edits?: Edits;
  drafter?: Drafter;
  /** Questions the user typed for the report to answer. They go straight after the summary. */
  questions?: ReportQuestion[];
  /** Gives the caller the page's element, for exporting it. */
  pageRef?: Ref<HTMLElement>;
}

/** The report itself: the page that is shown, printed and exported. */
export function ReportPage({ engine, period, scheme = DEFAULT_SCHEME, edits = NO_EDITS, drafter = ruleDrafter, questions = [], pageRef }: ReportPageProps) {
  const view = engine.template.views[engine.viewKey]!;
  const scope: TextScope = { engine, period };
  const numbering: Numbering = { figure: 0, table: 0 };
  const context: Context = { engine, period, numbering, drafter, scheme };
  const partial = engine.isPartial(period);
  const covered = engine.coverage(period);
  // Blocks that need a column the data does not have are left out.
  // So are blocks behind a yes-or-no setting that is off, such as a table that names people.
  const missing = (view.needs ?? []).filter((field) => !engine.hasField(field));
  const blocks =
    missing.length > 0
      ? []
      : view.blocks.filter(
          (block) =>
            (block.needs ?? []).every((field) => engine.hasField(field)) &&
            (!block.showWhen || engine.settings[block.showWhen] === true) &&
            (!block.needsValue || engine.value(block.needsValue, period).value !== null),
        );
  const fieldLabel = (key: string) => engine.template.fields.find((f) => f.key === key)?.label ?? key;
  let standfirst = '';
  if (missing.length === 0) {
    for (const way of standfirsts(view)) {
      standfirst = drafter.text(way, engine, period) ?? '';
      if (standfirst !== '') break;
    }
  }
  const otherViews = VIEW_KEYS.filter((v) => {
    const other = engine.template.views[v];
    return other && v !== engine.viewKey && (other.needs ?? []).every((field) => engine.hasField(field));
  });

  return (
    <EditsContext.Provider value={edits}>
    <article ref={pageRef} className="report-page" data-testid="report-page" data-scheme={scheme.id} style={schemeStyle(scheme)}>
      <header className="page-head">
        <EditableText id="kicker" auto={view.kicker ? (fillText(view.kicker, scope) ?? view.kicker) : ''} label="Line above the headline" className="page-kicker" placeholder="Add a line above the headline" />
        <EditableText id="title" auto={fillText(view.title, scope) ?? `${engine.template.name}: ${period.label}`} label="Headline" as="h1" />
        {(standfirst !== '' || edits.texts.standfirst) && (
          <EditableText id="standfirst" auto={standfirst} label="Summary" as="p" className="page-standfirst" multiline />
        )}
        {engine.undated && missing.length === 0 && (
          <p className="page-muted" data-testid="undated-note">
            {engine.datedByFile
              ? `This report counts every row in the file. The latest is dated ${formatDay(engine.asOf)}.`
              : `This file has no dates, so its figures are taken as they stood on ${formatDay(engine.asOf)}, the day it was loaded.`}
          </p>
        )}
        {partial && covered && !engine.undated && missing.length === 0 && (
          <p className="page-muted" data-testid="partial-note">
            {engine.grain === 'month'
              ? covered.end < period.end
                ? `${period.label} is not over yet. These figures run through ${formatDay(engine.asOf)} and will change.`
                : `${period.label} is covered from ${formatDay(covered.start)} only.`
              : `${period.label} covers ${covered.label} only${covered.end < period.end ? ', and is not over yet' : ''}.`}
          </p>
        )}
      </header>

      {missing.length > 0 && (
        <p className="page-muted" data-testid="view-needs">
          A {viewLabel(engine.template, engine.viewKey).toLowerCase()} {engine.template.name} report needs a {missing.map(fieldLabel).join(' and a ')} column, and
          this file has none matched.{' '}
          {otherViews.length > 0 ? `Choose ${otherViews.map((v) => viewLabel(engine.template, v)).join(' or ')} above, or go` : 'Go'} back to Data and match the
          column.
        </p>
      )}

      {missing.length === 0 && questions.length > 0 && <Questions questions={questions} engine={engine} period={period} drafter={drafter} />}

      {missing.length === 0 && blocks.length === 0 && (
        <p className="page-muted" data-testid="empty-view">
          The {viewLabel(engine.template, engine.viewKey).toLowerCase()} layout for {engine.template.name} has not been built yet.
        </p>
      )}

      {intoRows(blocks).map((row) => {
        const rendered = row.map((block) => ({ block, node: renderBlock(block, context) }));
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
            <EditableText key={i} id={`footnote:${i}`} auto={fillText(note, scope) ?? note} label={`Note ${i + 1}`} as="p" />
          ))}
        </footer>
      )}
    </article>
    </EditsContext.Provider>
  );
}
