import type { CSSProperties } from 'react';

/**
 * Colour schemes for the report page. A scheme restyles the page and its charts, on screen,
 * in print and in the export. Each one's chart colours were checked for colour-blind
 * separation on its page colour, and every text colour for contrast (see tests/schemes.test.ts).
 */
export interface Scheme {
  id: string;
  name: string;
  /** One line for the picker. */
  note: string;
  page: string;
  ink: string;
  ink2: string;
  /** The headline. */
  title: string;
  kicker: string;
  /** Hairlines between rows. */
  rule: string;
  /** The heavier rules above sections and key figures. */
  ruleStrong: string;
  good: string;
  bad: string;
  /**
   * The chart series, in the order a chart uses them. Most charts use the first two. All four
   * were checked against each other, pair by pair, for colour-blind separation.
   */
  series1: string;
  series2: string;
  series3: string;
  series4: string;
  grid: string;
  axis: string;
  /**
   * Draw the second and fourth series hatched (bars) or dashed (lines). For schemes where
   * colour alone cannot tell the series apart.
   */
  texture: boolean;
}

const base = {
  page: '#FFFFFF',
  ink: '#0E1620',
  ink2: '#4A5564',
  rule: '#D3D9E0',
  good: '#006C10',
  bad: '#B42318',
  grid: '#E9ECF0',
  axis: '#B9C0C9',
  texture: false,
};

export const SCHEMES: Scheme[] = [
  {
    ...base,
    id: 'default',
    name: 'Default',
    note: 'Ink and gold, blue and amber charts',
    title: '#0E1620',
    kicker: '#8A5A00',
    ruleStrong: '#0E1620',
    series1: '#1B64BE',
    series2: '#F2A600',
    series3: '#00A888',
    series4: '#EC4647',
  },
  {
    ...base,
    id: 'cds',
    name: 'CDS',
    note: 'School navy and red',
    title: '#003A70',
    kicker: '#C8102E',
    ruleStrong: '#003A70',
    bad: '#C8102E',
    // The brand navy is too dark to tell apart from other marks as a chart fill, so charts
    // use a lighter blue drawn from it, beside the brand red.
    series1: '#1F5AA6',
    series2: '#C8102E',
    series3: '#F2A600',
    series4: '#00A888',
    rule: '#D5D9DE',
    axis: '#B4BBC3',
  },
  {
    ...base,
    id: 'primary',
    name: 'Primary',
    note: 'Blue, red and yellow',
    ink: '#111111',
    ink2: '#4D4D4D',
    title: '#111111',
    kicker: '#1757AC',
    ruleStrong: '#F2A600',
    series1: '#1757AC',
    series2: '#EC4647',
    series3: '#F2A600',
    series4: '#008A17',
  },
  {
    ...base,
    id: 'grayscale',
    name: 'Grayscale',
    note: 'No colour; prints on any printer',
    ink: '#111111',
    ink2: '#4D4D4D',
    title: '#111111',
    kicker: '#4D4D4D',
    rule: '#D4D4D4',
    ruleStrong: '#111111',
    good: '#111111',
    bad: '#111111',
    series1: '#2B2B2B',
    series2: '#8C8C8C',
    series3: '#C4C4C4',
    series4: '#4F4F4F',
    grid: '#EBEBEB',
    axis: '#B5B5B5',
    texture: true,
  },
  {
    ...base,
    id: 'evergreen',
    name: 'Evergreen',
    note: 'Deep green and gold',
    title: '#14532D',
    kicker: '#8A5A00',
    ruleStrong: '#14532D',
    series1: '#008A17',
    series2: '#F2A600',
    series3: '#1B64BE',
    series4: '#D6468C',
  },
  {
    ...base,
    id: 'plum',
    name: 'Plum',
    note: 'Violet and teal',
    title: '#4A1D6B',
    kicker: '#0B7A6B',
    ruleStrong: '#4A1D6B',
    series1: '#6A4CE2',
    series2: '#00A888',
    series3: '#F2A600',
    series4: '#EC4647',
  },
];

export const DEFAULT_SCHEME = SCHEMES[0];

export function schemeById(id: string | undefined): Scheme {
  return SCHEMES.find((scheme) => scheme.id === id) ?? DEFAULT_SCHEME;
}

/** The scheme as CSS variables, set on the report page itself so an exported page carries them. */
export function schemeStyle(scheme: Scheme): CSSProperties {
  return {
    '--page': scheme.page,
    '--page-ink': scheme.ink,
    '--page-ink-2': scheme.ink2,
    '--page-title': scheme.title,
    '--page-kicker': scheme.kicker,
    '--page-rule': scheme.rule,
    '--page-rule-strong': scheme.ruleStrong,
    '--page-good': scheme.good,
    '--page-bad': scheme.bad,
    '--series-1': scheme.series1,
    '--series-2': scheme.series2,
    '--series-3': scheme.series3,
    '--series-4': scheme.series4,
    '--chart-grid': scheme.grid,
    '--chart-axis': scheme.axis,
  } as CSSProperties;
}
