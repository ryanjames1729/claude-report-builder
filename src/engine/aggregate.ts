/** Sum of the values, or null when there are none. */
export function sum(values: number[]): number | null {
  if (values.length === 0) return null;
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function mean(values: number[]): number | null {
  const total = sum(values);
  return total === null ? null : total / values.length;
}

/**
 * The value below which p percent of the values fall, interpolating between neighbours
 * (the method spreadsheets use for PERCENTILE and MEDIAN).
 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (Math.min(100, Math.max(0, p)) / 100) * (sorted.length - 1);
  const below = Math.floor(position);
  const above = Math.ceil(position);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

export function median(values: number[]): number | null {
  return percentile(values, 50);
}
