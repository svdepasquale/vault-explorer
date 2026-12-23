import { interpolateRgb } from 'd3';
import type { HotItem, Page } from '../../../shared/model.ts';
import { isScale, levelOf } from '../../app/scales.ts';
import type { VaultGraph } from './build.ts';
import type { Box } from './labels.ts';
import type { Region, RegionMap } from './regions.ts';
import { baseColor, edgeVisibility, type StyleContext } from './style.ts';

// How the pages of the map look in each state, and which names and links go with it. The land is
// drawn apart: no state takes a coast or a border away.

export type MapContext = Omit<StyleContext, 'hovered' | 'near'> & {
  /** Pages that pass the filters and the time cursor; `visible` narrows them to the focus. */
  shown: Set<string>;
  /** Distance of each page from the selected one, when the map is focused on it. */
  reach: Map<string, number> | null;
  /** Pages changed since the last visit, and those the open threads name. */
  changed: Set<string>;
  threads: Map<string, HotItem[]>;
};

/** Opacity of a page's colors by its distance from the focus. */
const HOPS = [1, 1, 0.68, 0.44];

/** How strongly a page's own colors are drawn, 0-1; 0 is a page that is not there. */
export function strength(
  id: string,
  ctx: MapContext,
  { near, dwelling, regions, region }: { near: Set<string>; dwelling: boolean; regions: ReadonlySet<number> | null; region: number },
): number {
  if (!ctx.shown.has(id)) return 0;
  if (ctx.reach) return HOPS[ctx.reach.get(id) ?? -1] ?? 0.08;
  if (ctx.highlight) return ctx.highlight.ranks[id] ? 1 : 0.18;
  if (regions) return regions.has(region) ? 1 : 0.18;
  if (ctx.time !== null || near.size === 0) return 1;
  return near.has(id) ? 1 : dwelling ? 0.55 : 0.28;
}

/** The colors of a page: its dot, and the fill of its cell. */
export function cellColors(page: Page, ctx: MapContext): { dot: string; fill: string } {
  const { palette, settings, derived, usage } = ctx;
  if (isScale(settings.colorBy)) {
    const level = palette.levels[levelOf(settings.colorBy, page, derived, usage) ?? -1];
    if (level) return level;
  }
  const dot = baseColor(page, { ...ctx, hovered: null, near: new Set() });
  return { dot, fill: interpolateRgb(palette.surface, dot)(palette.tint) };
}

/** Radius of a page's dot on screen: by the pages that link to it, never more than its cell can carry. */
export function dotRadius(inbound: number, room: number, close: boolean): number {
  return Math.min(Math.max(2.5, Math.min(9, 2 + 1.05 * Math.sqrt(inbound))), 0.21 * room, close ? 6 : 9);
}

/** How far the ring of a new or changed page reaches out of its dot, line included. */
export const RING = 3.25;

/** Where the bookmark of a page goes, from the middle of its dot: at two o'clock, lower where the cell is small. */
export function bookmarkBox(r: number, small: boolean): Box {
  const [w, h] = small ? [6, 7] : [7, 9];
  const at = (r + 2.5) * Math.SQRT1_2;
  return { x: at - 1, y: 2 - at - h, w, h };
}
export const bookmarkSmall = (room: number): boolean => room < 34;

export interface PageLinkOnMap {
  other: string;
  typed: boolean;
}

/** The links of a page to others that are drawn, typed ones first, then the most repeated. */
export function linksOf(id: string, graph: VaultGraph, ctx: MapContext): PageLinkOnMap[] {
  if (!graph.hasNode(id)) return [];
  const links: (PageLinkOnMap & { weight: number })[] = [];
  graph.forEachEdge(id, (_key, attrs, source, target) => {
    const other = source === id ? target : source;
    const { typed, body } = edgeVisibility(attrs, ctx.settings, ctx.time);
    if ((typed || body) && ctx.visible.has(other)) links.push({ other, typed, weight: attrs.weight });
  });
  return links.sort((a, b) => Number(b.typed) - Number(a.typed) || b.weight - a.weight || a.other.localeCompare(b.other));
}

/** The levels of the map: names of regions, names of pages, pages to read. */
export type Level = 'vault' | 'region' | 'page';
const NAMES_AT = 1.6;
const NAMES_BY = 3.2;
const READ_AT = 4.25;
export const MAX_SCALE = 8;
/** A level is left a little below the scale it is entered at, or it flickers there. */
const SLACK = 0.05;

/**
 * What is written at a scale. In a large window the whole map is already larger than the scale of
 * the pages' names: seen whole, at the scale `whole`, it still says its regions, and the pages come
 * a step closer. A map of a few pages is so large that there is room for their names from the start.
 */
export function levelAt(scale: number, before: Level, whole = 0): Level {
  if (scale >= READ_AT - (before === 'page' ? SLACK : 0)) return 'page';
  const names = Math.max(NAMES_AT, Math.min(1.1 * whole, NAMES_BY));
  return scale >= names - (before === 'vault' ? 0 : SLACK) ? 'region' : 'vault';
}

/** A region by one of its pages: regions are numbered anew on every map, their hub stays. */
export function regionWith(map: RegionMap, page: string | null): Region | null {
  const id = page === null ? undefined : map.cells.get(page)?.region;
  return id === undefined ? null : (map.regions[id] ?? null);
}

/** hot.md's markdown as plain text, for a line in a preview. */
export const plainText = (markdown: string): string =>
  markdown
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`_]{1,3}(?=\S)|(?<=\S)[*`_]{1,3}/g, '');
