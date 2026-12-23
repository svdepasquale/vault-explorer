import type { PageKind } from '../../shared/model.ts';

/** Concrete colors for canvas/WebGL (sigma) and Plot; mirrors styles/tokens.css. */
export type ThemeName = 'light' | 'dark';

export interface Palette {
  plane: string;
  surface: string;
  ink: string;
  ink2: string;
  ink3: string;
  grid: string;
  baseline: string;
  /** De-emphasis fill for nodes/edges outside the current focus. */
  dim: string;
  // Edge colors are opaque, pre-blended over the surface: translucent ones would
  // add up where lines cross.
  dimEdge: string;
  bodyEdge: string;
  typedEdge: string;
  kind: Record<PageKind, string>;
  /** Single-series emphasis hue (categorical slot 1). */
  accent: string;
  /** Blue sequential ramp for continuous magnitude (heatmaps), index 0 = near zero. */
  sequential: string[];
  /**
   * The four levels of activity, age and recall, weakest first: a page's dot, and the fill of its
   * cell on the map. The dots pass the validator as an ordinal ramp; so do the steps of the fills,
   * whose weakest one is meant to be faint: the dot in it (3.2:1 at least) and the coast show the page.
   */
  levels: { dot: string; fill: string }[];
  /** How much of a kind's color the cells of the map carry, over the surface. */
  tint: number;
  status: { good: string; warning: string; serious: string; critical: string };
}

const SEQUENTIAL = [
  '#cde2fb',
  '#b7d3f6',
  '#9ec5f4',
  '#86b6ef',
  '#6da7ec',
  '#5598e7',
  '#3987e5',
  '#2a78d6',
  '#256abf',
  '#1c5cab',
  '#184f95',
  '#104281',
  '#0d366b',
];
const STATUS = { good: '#0ca30c', warning: '#fab219', serious: '#ec835a', critical: '#d03b3b' };

export const PALETTES: Record<ThemeName, Palette> = {
  light: {
    plane: '#f9f9f7',
    surface: '#fcfcfb',
    ink: '#0b0b0b',
    ink2: '#52514e',
    ink3: '#898781',
    grid: '#e1e0d9',
    baseline: '#c3c2b7',
    dim: '#e1e0d9',
    dimEdge: '#f2f2f1',
    bodyEdge: '#d7d6d5',
    typedEdge: '#7d7c79',
    kind: {
      entity: '#2a78d6',
      source: '#eda100',
      runbook: '#e87ba4',
      profile: '#008300',
      meta: '#898781',
      fold: '#898781',
      nav: '#898781',
    },
    accent: '#2a78d6',
    sequential: SEQUENTIAL,
    levels: [
      { dot: '#3987e5', fill: '#ebf1f8' },
      { dot: '#256abf', fill: '#c1d7f1' },
      { dot: '#184f95', fill: '#97bde9' },
      { dot: '#0d366b', fill: '#6da2e2' },
    ],
    tint: 0.28,
    status: STATUS,
  },
  dark: {
    plane: '#0d0d0d',
    surface: '#1a1a19',
    ink: '#ffffff',
    ink2: '#c3c2b7',
    ink3: '#898781',
    grid: '#2c2c2a',
    baseline: '#383835',
    dim: '#2c2c2a',
    dimEdge: '#222221',
    bodyEdge: '#353532',
    typedEdge: '#83827b',
    kind: {
      entity: '#3987e5',
      source: '#c98500',
      runbook: '#d55181',
      profile: '#008300',
      meta: '#898781',
      fold: '#898781',
      nav: '#898781',
    },
    accent: '#3987e5',
    // Dark mode flips the sequential anchor: near-zero recedes into the dark surface.
    sequential: [...SEQUENTIAL].reverse(),
    levels: [
      { dot: '#2a78d6', fill: '#1c2329' },
      { dot: '#5598e7', fill: '#233952' },
      { dot: '#86b6ef', fill: '#294e7b' },
      { dot: '#cde2fb', fill: '#2f64a4' },
    ],
    tint: 0.36,
    status: STATUS,
  },
};
