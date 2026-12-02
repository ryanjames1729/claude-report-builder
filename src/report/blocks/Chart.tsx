import { useId, useState, type ReactNode } from 'react';
import { axisNumber, niceScale, ticks } from '../scale';
import { useWidth } from '../useWidth';

/**
 * The report's charts, drawn as plain SVG so they print sharply and copy into the HTML export.
 * Rules they follow are in design/DESIGN.md: one axis, thin marks, a legend for two or more
 * series, labels on line ends only, text in ink colours, and a hover readout on screen.
 */

export interface Series {
  label: string;
  values: (number | null)[];
  /** A CSS colour, normally one of the page's series tokens. */
  color: string;
  /** Hatch this series' bars and dash its line, for schemes where colour alone cannot tell series apart. */
  textured?: boolean;
}

/** Diagonal lines over a series' own colour: the second way to tell it from its neighbour. */
function Hatch({ id, color }: { id: string; color: string }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill={color} />
      <rect width="2.5" height="6" fill="var(--page)" />
    </pattern>
  );
}

export interface PeriodLabel {
  /** For the axis: "Nov ’26", "12". */
  short: string;
  /** For the readout: "November 2026". */
  long: string;
}

type Format = (value: number | null) => string;

const FULL_WIDTH = 688;
const M = { top: 12, right: 8, bottom: 26, left: 38 };

function swatchFill(item: { color: string; shape: 'box' | 'line' | 'mark'; textured?: boolean }): string {
  if (!item.textured) return item.color;
  return item.shape === 'line'
    ? `repeating-linear-gradient(90deg, ${item.color} 0 4px, transparent 4px 7px)`
    : `repeating-linear-gradient(45deg, ${item.color} 0 2.5px, var(--page) 2.5px 4.5px)`;
}

function Legend({ items }: { items: { label: string; color: string; shape: 'box' | 'line' | 'mark'; value?: string; textured?: boolean }[] }) {
  return (
    <div className="chart-legend">
      {items.map((item) => (
        <span key={item.label} className="chart-key">
          <i className={`chart-swatch chart-swatch-${item.shape}`} style={{ background: swatchFill(item) }} aria-hidden="true" />
          {item.label}
          {item.value !== undefined && <b>{item.value}</b>}
        </span>
      ))}
    </div>
  );
}

function Tip({ x, width, title, rows }: { x: number; width: number; title: string; rows: { label: string; value: string; color?: string }[] }) {
  // Keep the readout inside the chart: flip to the other side of the pointer past the middle.
  const onLeft = x > width / 2;
  return (
    <div className="chart-tip" style={onLeft ? { right: width - x + 10 } : { left: x + 10 }} aria-hidden="true">
      <strong>{title}</strong>
      {rows.map((row) => (
        <span key={row.label} className="chart-tip-row">
          {row.color && <i className="chart-swatch chart-swatch-box" style={{ background: row.color }} />}
          <span>{row.label}</span>
          <b>{row.value}</b>
        </span>
      ))}
    </div>
  );
}

/** The same numbers as the chart, for screen readers and anyone who cannot use the picture. */
function DataTable({ caption, periods, series, format }: { caption: string; periods: PeriodLabel[]; series: Series[]; format: Format }) {
  return (
    <div className="visually-hidden">
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Period</th>
          {series.map((s) => (
            <th key={s.label} scope="col">
              {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {periods.map((p, i) => (
          <tr key={p.long}>
            <th scope="row">{p.long}</th>
            {series.map((s) => (
              <td key={s.label}>{format(s.values[i])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

/** A bar that is rounded at its data end and square on the baseline. */
function columnPath(x: number, y: number, w: number, baseline: number): string {
  const h = baseline - y;
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${baseline}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${baseline}Z`;
}

interface Frame {
  width: number;
  height: number;
  plotW: number;
  plotH: number;
  y: (value: number) => number;
  slot: number;
  center: (index: number) => number;
}

function frame(width: number, height: number, count: number, max: number, right = M.right, min = 0): Frame {
  const plotW = Math.max(40, width - M.left - right);
  const plotH = height - M.top - M.bottom;
  const slot = plotW / Math.max(1, count);
  return {
    width,
    height,
    plotW,
    plotH,
    y: (value) => M.top + plotH - ((value - min) / (max - min)) * plotH,
    slot,
    center: (index) => M.left + slot * (index + 0.5),
  };
}

function Axes({ f, tickValues, label, periods, right = M.right }: { f: Frame; tickValues: number[]; label: (v: number) => string; periods: PeriodLabel[]; right?: number }) {
  // Show as many period labels as fit, always including the last one.
  const longest = Math.max(...periods.map((p) => p.short.length), 1);
  const every = Math.max(1, Math.ceil((longest * 6.6 + 8) / f.slot));
  const last = periods.length - 1;
  return (
    <g aria-hidden="true">
      {tickValues.map((value, i) => (
        <g key={value}>
          <line className={i === 0 ? 'chart-axis' : 'chart-grid'} x1={M.left} x2={f.width - right} y1={f.y(value)} y2={f.y(value)} />
          <text className="chart-tick" x={M.left - 8} y={f.y(value) + 4} textAnchor="end">
            {label(value)}
          </text>
        </g>
      ))}
      {periods.map((p, i) =>
        (last - i) % every === 0 ? (
          <text key={i} className="chart-tick" x={f.center(i)} y={f.height - 8} textAnchor="middle">
            {p.short}
          </text>
        ) : null,
      )}
    </g>
  );
}

function useHover() {
  const [active, setActive] = useState<number | null>(null);
  return { active, setActive };
}

function HitAreas({ f, count, setActive }: { f: Frame; count: number; setActive: (index: number | null) => void }) {
  return (
    <g onPointerLeave={() => setActive(null)}>
      {Array.from({ length: count }, (_, i) => (
        <rect key={i} className="chart-hit" x={M.left + f.slot * i} y={M.top} width={f.slot} height={f.plotH} onPointerEnter={() => setActive(i)} />
      ))}
    </g>
  );
}

function ChartFrame({ children, summary, half }: { children: (width: number) => ReactNode; summary: string; half: boolean }) {
  const { ref, width } = useWidth<HTMLDivElement>(half ? (FULL_WIDTH - 32) / 2 : FULL_WIDTH);
  return (
    <div ref={ref} className="chart" role="group" aria-label={summary}>
      {children(width)}
    </div>
  );
}

interface TimeChartProps {
  caption: string;
  periods: PeriodLabel[];
  format: Format;
  half: boolean;
}

/** Vertical bars, one group per period. The legend carries the values of the latest period all series reach. */
export function ColumnsChart({ caption, periods, series, format, half }: TimeChartProps & { series: Series[] }) {
  const { active, setActive } = useHover();
  const hatchId = useId();
  const max = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const scale = niceScale(max);
  const height = half ? 200 : 232;
  // The legend's values come from the latest period every series reaches: for a budget laid out
  // to the end of the year, that is the last month with spending, not the last month of the year.
  let last = periods.length - 1;
  for (let i = last; i >= 0; i--) {
    if (series.every((one) => one.values[i] !== null)) {
      last = i;
      break;
    }
  }

  return (
    <ChartFrame summary={caption} half={half}>
      {(width) => {
        const f = frame(width, height, periods.length, scale.max);
        const k = series.length;
        const bar = Math.min(24, Math.max(2, (f.slot - 8 - 2 * (k - 1)) / k));
        const group = k * bar + (k - 1) * 2;
        return (
          <>
            {k > 1 && (
              <Legend
                items={series.map((s) => ({ label: s.label, color: s.color, shape: 'box' as const, value: format(s.values[last]), textured: s.textured }))}
              />
            )}
            <div className="chart-plot">
              <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={caption}>
                <defs>{series.map((s, si) => (s.textured ? <Hatch key={si} id={`${hatchId}-${si}`} color={s.color} /> : null))}</defs>
                <Axes f={f} tickValues={ticks(scale)} label={(v) => axisNumber(v, scale.max)} periods={periods} />
                {series.map((s, si) =>
                  s.values.map((value, i) =>
                    value ? (
                      <path
                        key={`${si}-${i}`}
                        d={columnPath(f.center(i) - group / 2 + si * (bar + 2), f.y(value), bar, f.y(0))}
                        fill={s.textured ? `url(#${hatchId}-${si})` : s.color}
                        opacity={active === null || active === i ? 1 : 0.45}
                      />
                    ) : null,
                  ),
                )}
                <HitAreas f={f} count={periods.length} setActive={setActive} />
              </svg>
              {active !== null && (
                <Tip
                  x={f.center(active)}
                  width={width}
                  title={periods[active].long}
                  rows={series.map((s) => ({ label: s.label, value: format(s.values[active]), color: s.color }))}
                />
              )}
            </div>
            <DataTable caption={caption} periods={periods} series={series} format={format} />
          </>
        );
      }}
    </ChartFrame>
  );
}

function linePath(points: ([number, number] | null)[]): string {
  let d = '';
  let pen = false;
  for (const point of points) {
    if (!point) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${point[0].toFixed(1)},${point[1].toFixed(1)}`;
    pen = true;
  }
  return d;
}

/** Keeps the end labels of nearby lines from sitting on top of each other. */
function spread(ys: number[], gap: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let n = 1; n < order.length; n++) {
    if (order[n].y - order[n - 1].y < gap) {
      const push = (gap - (order[n].y - order[n - 1].y)) / 2;
      order[n - 1].y -= push;
      order[n].y += push;
    }
  }
  const out = [...ys];
  for (const item of order) out[item.i] = item.y;
  return out;
}

/** Lines over time, each labelled with its latest value at the right-hand end. */
export function LinesChart({ caption, periods, series, format, half, percent, zoom = false }: TimeChartProps & { series: Series[]; percent: boolean; zoom?: boolean }) {
  const { active, setActive } = useHover();
  const present = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const max = Math.max(0, ...present);
  // A rate that stays near the top, such as attendance, is a flat line on a 0 to 100% axis.
  // Zoomed, the axis starts at a round figure below the lowest value, and says so in its labels.
  const lowest = present.length ? Math.min(...present) : 0;
  const floor = zoom && percent ? (lowest >= 0.9 ? 0.9 : lowest >= 0.8 ? 0.8 : lowest >= 0.5 ? 0.5 : 0) : 0;
  const zoomed = floor > 0;
  const scale = percent ? { max: 1, step: zoomed ? (floor === 0.5 ? 0.1 : 0.05) : 0.25 } : niceScale(max);
  const tickValues = ticks(scale).filter((value) => value >= floor - 1e-9);
  const height = half ? 200 : 232;
  const right = 50;

  return (
    <ChartFrame summary={caption} half={half}>
      {(width) => {
        const f = frame(width, height, periods.length, scale.max, right, floor);
        const points = series.map((s) => s.values.map((v, i): [number, number] | null => (v === null ? null : [f.center(i), f.y(v)])));
        const ends = points.map((p) => [...p].reverse().find((point) => point !== null) ?? null);
        const labelY = spread(ends.map((end) => end?.[1] ?? 0), 14);
        return (
          <>
            {series.length > 1 && <Legend items={series.map((s) => ({ label: s.label, color: s.color, shape: 'line' as const, textured: s.textured }))} />}
            <div className="chart-plot">
              <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={caption}>
                <Axes
                  f={f}
                  tickValues={tickValues}
                  label={(v) => (percent ? (zoomed || Math.round(v * 100) % 50 === 0 ? `${Math.round(v * 100)}%` : '') : axisNumber(v, scale.max))}
                  periods={periods}
                  right={right}
                />
                {active !== null && <line className="chart-cross" x1={f.center(active)} x2={f.center(active)} y1={M.top} y2={f.y(floor)} />}
                {series.map((s, si) => (
                  <path key={s.label} d={linePath(points[si])} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.textured ? '5 4' : undefined} />
                ))}
                {series.map((s, si) => {
                  const end = ends[si];
                  const lastValue = [...s.values].reverse().find((v) => v !== null) ?? null;
                  return end ? (
                    <g key={s.label}>
                      <circle className="chart-dot" cx={end[0]} cy={end[1]} r={5} fill={s.color} />
                      <text className="chart-end" x={end[0] + 10} y={labelY[si] + 4}>
                        {format(lastValue)}
                      </text>
                    </g>
                  ) : null;
                })}
                {active !== null &&
                  series.map((s, si) => {
                    const point = points[si][active];
                    return point ? <circle key={s.label} className="chart-dot" cx={point[0]} cy={point[1]} r={5} fill={s.color} /> : null;
                  })}
                <HitAreas f={f} count={periods.length} setActive={setActive} />
              </svg>
              {active !== null && (
                <Tip
                  x={f.center(active)}
                  width={width}
                  title={periods[active].long}
                  rows={series.map((s) => ({ label: s.label, value: format(s.values[active]), color: s.color }))}
                />
              )}
            </div>
            <DataTable caption={caption} periods={periods} series={series} format={format} />
          </>
        );
      }}
    </ChartFrame>
  );
}

/** Bars for one count and a line for another, on the one axis they share. */
export function ColumnsAndLineChart({ caption, periods, columns, line, format, half }: TimeChartProps & { columns: Series; line: Series }) {
  const { active, setActive } = useHover();
  const max = Math.max(0, ...columns.values.map((v) => v ?? 0), ...line.values.map((v) => v ?? 0));
  const scale = niceScale(max);
  const height = half ? 200 : 232;
  const right = 36;

  return (
    <ChartFrame summary={caption} half={half}>
      {(width) => {
        const f = frame(width, height, periods.length, scale.max, right);
        const bar = Math.min(24, Math.max(2, f.slot - 3));
        const points = line.values.map((v, i): [number, number] | null => (v === null ? null : [f.center(i), f.y(v)]));
        const end = [...points].reverse().find((p) => p !== null) ?? null;
        const lastValue = [...line.values].reverse().find((v) => v !== null) ?? null;
        return (
          <>
            <Legend
              items={[
                { label: columns.label, color: columns.color, shape: 'box' },
                { label: line.label, color: line.color, shape: 'line' },
              ]}
            />
            <div className="chart-plot">
              <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={caption}>
                <Axes f={f} tickValues={ticks(scale)} label={(v) => axisNumber(v, scale.max)} periods={periods} right={right} />
                {columns.values.map((value, i) =>
                  value ? (
                    <path key={i} d={columnPath(f.center(i) - bar / 2, f.y(value), bar, f.y(0))} fill={columns.color} opacity={active === null || active === i ? 1 : 0.45} />
                  ) : null,
                )}
                <path d={linePath(points)} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {end && (
                  <>
                    <circle className="chart-dot" cx={end[0]} cy={end[1]} r={5} fill={line.color} />
                    <text className="chart-end" x={end[0] + 10} y={end[1] + 4}>
                      {format(lastValue)}
                    </text>
                  </>
                )}
                {active !== null && points[active] && (
                  <circle className="chart-dot" cx={points[active]![0]} cy={points[active]![1]} r={5} fill={line.color} />
                )}
                <HitAreas f={f} count={periods.length} setActive={setActive} />
              </svg>
              {active !== null && (
                <Tip
                  x={f.center(active)}
                  width={width}
                  title={periods[active].long}
                  rows={[
                    { label: columns.label, value: format(columns.values[active]), color: columns.color },
                    { label: line.label, value: format(line.values[active]), color: line.color },
                  ]}
                />
              )}
            </div>
            <DataTable caption={caption} periods={periods} series={[columns, line]} format={format} />
          </>
        );
      }}
    </ChartFrame>
  );
}

export interface BarRow {
  name: string;
  value: number | null;
  /** The comparison period's value, drawn as a marker. */
  compare?: number | null;
}

interface BarsChartProps {
  caption: string;
  rows: BarRow[];
  format: Format;
  color: string;
  /** Names for the legend: this period, and the comparison if there is one. */
  currentLabel: string;
  compareLabel?: string;
  half: boolean;
}

/** Horizontal bars, largest first, each labelled with its value. A tick marks the comparison period. */
export function BarsChart({ caption, rows, format, color, currentLabel, compareLabel, half }: BarsChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...rows.flatMap((r) => [r.value ?? 0, r.compare ?? 0]));
  const scale = niceScale(max);
  const rowHeight = 28;
  const barHeight = 14;
  const height = rows.length * rowHeight + 4;

  return (
    <ChartFrame summary={caption} half={half}>
      {(width) => {
        // Names get up to 210px, or about two fifths of a narrow chart; longer ones are cut with an ellipsis.
        const labelWidth = Math.min(210, Math.max(110, width * 0.42));
        const fits = Math.floor((labelWidth - 12) / 6.7);
        const shorten = (name: string) => (name.length > fits ? `${name.slice(0, Math.max(1, fits - 1)).trimEnd()}…` : name);
        const valueRoom = 44;
        const plotW = Math.max(40, width - labelWidth - valueRoom);
        const x = (value: number) => labelWidth + (value / scale.max) * plotW;
        return (
          <>
            <Legend
              items={[
                { label: currentLabel, color, shape: 'box' },
                ...(compareLabel ? [{ label: compareLabel, color: 'var(--page-ink)', shape: 'mark' as const }] : []),
              ]}
            />
            <div className="chart-plot">
              <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={caption}>
                <line className="chart-axis" x1={labelWidth} x2={labelWidth} y1={0} y2={height} />
                {rows.map((row, i) => {
                  const mid = i * rowHeight + rowHeight / 2 + 2;
                  const end = x(row.value ?? 0);
                  const mark = row.compare !== undefined && row.compare !== null ? x(row.compare) : null;
                  const r = Math.min(4, (end - labelWidth) / 2);
                  const top = mid - barHeight / 2;
                  return (
                    <g key={row.name} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}>
                      <rect className="chart-hit" x={0} y={i * rowHeight + 2} width={width} height={rowHeight} />
                      <text className="chart-label" x={labelWidth - 10} y={mid + 4} textAnchor="end">
                        {shorten(row.name)}
                      </text>
                      {end > labelWidth && (
                        <path
                          d={`M${labelWidth},${top}H${end - r}Q${end},${top} ${end},${top + r}V${top + barHeight - r}Q${end},${top + barHeight} ${end - r},${top + barHeight}H${labelWidth}Z`}
                          fill={color}
                          opacity={active === null || active === i ? 1 : 0.45}
                        />
                      )}
                      {mark !== null && <line className="chart-mark" x1={mark} x2={mark} y1={top - 4} y2={top + barHeight + 4} />}
                      <text className="chart-value" x={Math.max(end, mark ?? 0) + 8} y={mid + 4}>
                        {format(row.value)}
                      </text>
                    </g>
                  );
                })}
              </svg>
              {active !== null && (
                <Tip
                  x={labelWidth + 12}
                  width={width}
                  title={rows[active].name}
                  rows={[
                    { label: currentLabel, value: format(rows[active].value), color },
                    ...(compareLabel ? [{ label: compareLabel, value: format(rows[active].compare ?? null) }] : []),
                  ]}
                />
              )}
            </div>
            <div className="visually-hidden">
            <table>
              <caption>{caption}</caption>
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col">{currentLabel}</th>
                  {compareLabel && <th scope="col">{compareLabel}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td>{format(row.value)}</td>
                    {compareLabel && <td>{format(row.compare ?? null)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        );
      }}
    </ChartFrame>
  );
}
