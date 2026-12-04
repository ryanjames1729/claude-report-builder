import type { Engine } from '../../engine/evaluate';
import { fillText, periodAt } from '../../engine/facts';
import { formatChange, formatValue } from '../../engine/format';
import type { Period } from '../../engine/periods';
import type { BlockOf } from '../../templates/schema';

interface KpiTilesProps {
  block: BlockOf<'keyFigures'>;
  engine: Engine;
  period: Period;
}

/** The row of large numbers. Each shows its change against the period before, in words and a sign. */
export function KpiTiles({ block, engine, period }: KpiTilesProps) {
  const scope = { engine, period };
  const previous = periodAt(scope, 'previous');

  return (
    <div className="figures" data-testid="key-figures">
      {block.figures
        .filter((figure) => engine.hasMetric(figure.metric) && (figure.needs ?? []).every((field) => engine.hasField(field)))
        .filter((figure) => !figure.needsValue || engine.value(figure.needsValue, period).value !== null)
        .map((figure) => {
        const metric = engine.template.metrics.find((m) => m.key === figure.metric)!;
        const now = engine.value(figure.metric, period).value;
        const before = engine.covers(previous) ? engine.value(figure.metric, previous).value : null;
        const change = formatChange(metric, now, before);
        const label = (figure.label && fillText(figure.label, scope)) ?? metric.label;
        const detail = figure.detail ? fillText(figure.detail, scope) : null;
        return (
          <div key={figure.metric} className="figure" data-metric={figure.metric}>
            <span className="figure-label">{label}</span>
            <b className="figure-value">{formatValue(metric, now)}</b>
            {figure.compare && engine.comparable(figure.metric, period, previous) && <span className="figure-note">
              {change ? (
                <>
                  <span className={`tone-${change.tone}`}>{change.text}</span>
                  {change.direction === 'same' ? ' from ' : ' vs '}
                  {previous.name}
                </>
              ) : (
                `Nothing to compare in ${previous.name}`
              )}
            </span>}
            {detail && <span className="figure-note">{detail}</span>}
          </div>
        );
      })}
    </div>
  );
}
