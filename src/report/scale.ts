/** A round number at or above `max`, and the tick step that divides it evenly: 0, 100, 200, 300, 400. */
export function niceScale(max: number, targetTicks = 4): { max: number; step: number } {
  if (!Number.isFinite(max) || max <= 0) return { max: 1, step: 1 };
  const rough = max / targetTicks;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  // Counts never need fractional ticks.
  const whole = max >= targetTicks ? Math.max(1, Math.ceil(step)) : step;
  return { max: Math.ceil(max / whole) * whole, step: whole };
}

export function ticks(scale: { max: number; step: number }): number[] {
  const list: number[] = [];
  for (let value = 0; value <= scale.max + scale.step / 1000; value += scale.step) list.push(Number(value.toFixed(6)));
  return list;
}

/** Axis numbers stay short: 1,200 in full, 12K once the axis passes ten thousand. */
export function axisNumber(value: number, axisMax: number): string {
  if (axisMax >= 10_000) return `${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`;
  return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}
