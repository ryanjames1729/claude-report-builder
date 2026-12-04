import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHEME, schemeById, SCHEMES, schemeStyle } from '../src/report/schemes';

/** sRGB hex to linear-light RGB. */
function linear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
}

/** WCAG contrast ratio between two colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b2] = linear(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Linear RGB to OKLab, the space colour differences are measured in. */
function oklab([r, g, b]: [number, number, number]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// How colours look with the two common forms of red-green colour blindness (Viénot et al., 1999).
const SIMULATIONS: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]],
  deutan: [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]],
};

/** The smallest difference between two colours across normal and colour-blind vision, on a 0 to 100 scale. */
function worstDifference(a: string, b: string): number {
  return Math.min(
    ...Object.values(SIMULATIONS).map((m) => {
      const seen = (hex: string) => {
        const rgb = linear(hex);
        return oklab(m.map((row) => Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])) as [number, number, number]);
      };
      const [x, y] = [seen(a), seen(b)];
      return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) * 100;
    }),
  );
}

describe('colour schemes', () => {
  it('offers the six named schemes, Default first', () => {
    expect(SCHEMES.map((s) => s.name)).toEqual(['Default', 'CDS', 'Primary', 'Grayscale', 'Evergreen', 'Plum']);
    expect(new Set(SCHEMES.map((s) => s.id)).size).toBe(6);
    expect(schemeById('plum').name).toBe('Plum');
    expect(schemeById('no-such-scheme')).toBe(DEFAULT_SCHEME);
    expect(schemeById(undefined)).toBe(DEFAULT_SCHEME);
  });

  it('uses the school colours as given: navy for headings, red for the kicker and one series', () => {
    const cds = schemeById('cds');
    expect([cds.title, cds.ruleStrong]).toEqual(['#003A70', '#003A70']);
    expect([cds.kicker, cds.series2]).toEqual(['#C8102E', '#C8102E']);
  });

  describe.each(SCHEMES)('$name', (scheme) => {
    it('keeps every text colour readable on the page (at least 4.5 to 1)', () => {
      for (const role of ['ink', 'ink2', 'title', 'kicker', 'good', 'bad'] as const) {
        expect(contrast(scheme[role], scheme.page), `${role} ${scheme[role]}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    const series = [scheme.series1, scheme.series2, scheme.series3, scheme.series4];

    it('keeps the two main chart series apart, including for colour-blind readers', () => {
      if (scheme.texture) {
        // Without colour, the series differ in lightness and the second is hatched or dashed.
        expect(contrast(scheme.series1, scheme.series2)).toBeGreaterThanOrEqual(3);
        expect(contrast(scheme.series2, scheme.page)).toBeGreaterThanOrEqual(3);
      } else {
        expect(worstDifference(scheme.series1, scheme.series2)).toBeGreaterThanOrEqual(8);
      }
    });

    it('keeps a third and fourth series apart from the rest, pair by pair', () => {
      for (let a = 0; a < series.length; a += 1) {
        for (let b = a + 1; b < series.length; b += 1) {
          if (scheme.texture) {
            // Greys only: two solid fills, or two hatched ones, must be well apart in lightness.
            // A solid and a hatched fill are told apart by the hatching.
            if (a % 2 === b % 2) expect(contrast(series[a], series[b]), `${series[a]} ${series[b]}`).toBeGreaterThanOrEqual(2);
            for (const colour of [series[a], series[b]]) expect(colour).toMatch(/^#([0-9A-F]{2})\1\1$/);
          } else {
            expect(worstDifference(series[a], series[b]), `${series[a]} ${series[b]}`).toBeGreaterThanOrEqual(8);
          }
        }
      }
    });

    it('keeps chart marks visible on the page', () => {
      // The darker series must clear 3 to 1. A lighter one below that is allowed only
      // because charts label its values (legend values and line ends).
      expect(contrast(scheme.series1, scheme.page)).toBeGreaterThanOrEqual(3);
      for (const colour of series.slice(1)) expect(contrast(colour, scheme.page), colour).toBeGreaterThanOrEqual(1.7);
      expect(contrast(scheme.series2, scheme.page)).toBeGreaterThanOrEqual(2);
    });

    it('turns into CSS variables for the page', () => {
      const style = schemeStyle(scheme) as Record<string, string>;
      expect(style['--page-title']).toBe(scheme.title);
      expect(style['--series-2']).toBe(scheme.series2);
      expect(style['--series-3']).toBe(scheme.series3);
      expect(style['--series-4']).toBe(scheme.series4);
    });
  });
});
