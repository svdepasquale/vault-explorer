import { isOneSided, type Page, type RecallUsage, type Relation } from '../../../shared/model.ts';
import type { Derived } from '../../app/derived.ts';
import type { Palette } from '../../app/palette.ts';
import { isScale, levelOf } from '../../app/scales.ts';
import { changedPages, commitsSince } from '../../app/seen.ts';
import { hiddenOnGraph, type GraphSettings, type Highlight } from '../../app/store.ts';
import type { EdgeAttrs, VaultGraph } from './build.ts';

// Styling and visibility rules shared by the 2D (sigma) and 3D renderers.

/** Above this many changed pages their names cover each other: they are left to the pointer and the Labels setting. */
const CHANGED_NAMES_MAX = 25;

/** The pages lit by the store's highlight, as page id → the ranks of its passages (none for the changed pages). */
export type LitPages =
  | { query: string; ranks: Record<string, number[]> }
  /** `named`: few enough of them are drawn to write their names. */
  | { since: string; ranks: Record<string, number[]>; named: boolean };

/** `#1, #2 `, before the name of a page that a query found. */
export const rankPrefix = (ranks: number[] | undefined): string => (ranks?.length ? `${ranks.map((r) => `#${r}`).join(', ')} ` : '');

/** The pages a highlight is about, now: those of a "since" are counted again when commits land. */
export function litPages(highlight: Highlight | null, derived: Derived, visible: Set<string>): LitPages | null {
  if (!highlight || 'query' in highlight) return highlight;
  const pages = changedPages(commitsSince(derived.model.commits, highlight.since), derived.pageById);
  return {
    since: highlight.since.date,
    ranks: Object.fromEntries(pages.map((page) => [page.id, []])),
    named: pages.filter((page) => visible.has(page.id)).length <= CHANGED_NAMES_MAX,
  };
}

export interface StyleContext {
  derived: Derived;
  settings: GraphSettings;
  selected: string | null;
  highlight: LitPages | null;
  palette: Palette;
  /** What the automatic recall pointed to, for the color mode that shows it. */
  usage: RecallUsage | null;
  hovered: string | null;
  /** The focus page (see focusOf) and the pages joined to it by a drawn edge. */
  near: Set<string>;
  /** Epoch ms of the time-travel cursor, or null for "now". */
  time: number | null;
  visible: Set<string>;
}

/** Pages born within this window before the cursor are drawn as "new" during time travel. */
export function newbornWindow(range: [number, number] | null): number {
  if (!range) return 0;
  return Math.max(4 * 86_400_000, (range[1] - range[0]) / 30);
}

export function matchesEmphasis(page: Page, settings: GraphSettings): boolean {
  const { field, value } = settings.emphasis;
  if (!value) return false;
  if (field === 'status') return page.status === value;
  return page.tags.includes(value);
}

export function baseColor(page: Page, ctx: StyleContext): string {
  const { settings, palette, derived, usage } = ctx;
  if (isScale(settings.colorBy)) return palette.levels[levelOf(settings.colorBy, page, derived, usage) ?? -1]?.dot ?? palette.ink3;
  // Until a tag or a status is chosen there is nothing to tell apart: the kinds stay.
  if (settings.colorBy === 'emphasis' && settings.emphasis.value) return matchesEmphasis(page, settings) ? palette.accent : palette.dim;
  return palette.kind[page.kind];
}

/** Which halves of an edge are drawn; under time travel the relations and the body links each count from their own date. */
export function edgeVisibility(attrs: EdgeAttrs, settings: GraphSettings, time: number | null): { typed: boolean; body: boolean } {
  const existed = (since: number | null | undefined): boolean => time === null || since == null || since <= time;
  // A predicate asked for shows its relations, also when the others are switched off.
  const typed =
    (settings.showRelations || settings.predicate !== null) &&
    attrs.relations.length > 0 &&
    (settings.predicate
      ? attrs.predicates.includes(settings.predicate) && existed(attrs.predicateSince[settings.predicate])
      : existed(attrs.typedSince));
  const body = settings.showBodyLinks && !settings.predicate && (attrs.body > 0 || attrs.related) && existed(attrs.bodySince);
  return { typed, body };
}

/** The relations of a typed edge actually drawn under the predicate filter and the time cursor. */
function drawnRelations(attrs: EdgeAttrs, settings: GraphSettings, time: number | null): Relation[] {
  return attrs.relations.filter((r) => {
    if (settings.predicate && r.predicate !== settings.predicate) return false;
    const since = attrs.predicateSince[r.predicate] ?? null;
    return time === null || since === null || since <= time;
  });
}

/**
 * Which ends of a visible typed edge carry an arrowhead. A pair has one edge, stored in the
 * direction of its first relation, but the relations drawn may run the other way, or both.
 */
export function edgeArrow(
  attrs: EdgeAttrs,
  source: string,
  settings: GraphSettings,
  time: number | null,
): Exclude<EdgeAttrs['type'], 'line'> {
  const drawn = drawnRelations(attrs, settings, time);
  if (!drawn.some((r) => r.from !== source)) return 'arrow';
  return drawn.some((r) => r.from === source) ? 'arrowBoth' : 'arrowBack';
}

/** Pages shown under the filters and the time cursor; `among` keeps to some pages (those of the map). */
export function pagesShown(
  derived: Derived,
  settings: GraphSettings,
  selected: string | null,
  time: number | null,
  among?: { has: (id: string) => boolean },
): Set<string> {
  const shown = new Set<string>();
  for (const page of derived.model.pages) {
    if (among && !among.has(page.id)) continue;
    if (time !== null) {
      const born = derived.bornAt(page);
      if (born !== null && born > time) continue;
    }
    // The focused page itself passes the kind/archive filters (its neighbours do not).
    if (hiddenOnGraph(page, settings) && !(settings.focusDepth > 0 && page.id === selected)) continue;
    shown.add(page.id);
  }
  return shown;
}

/**
 * The pages within `focusDepth` links of the selected one, with their distance, through pages and
 * links that are shown; null without a focus.
 */
export function focusReach(
  graph: VaultGraph,
  shown: Set<string>,
  settings: GraphSettings,
  selected: string | null,
  time: number | null,
): Map<string, number> | null {
  if (!selected || settings.focusDepth <= 0 || !shown.has(selected)) return null;
  const reached = new Map([[selected, 0]]);
  for (const [node, depth] of reached) {
    if (depth === settings.focusDepth) break;
    graph.forEachEdge(node, (_edge, attrs, source, target) => {
      const v = edgeVisibility(attrs, settings, time);
      const other = source === node ? target : source;
      if ((v.typed || v.body) && shown.has(other) && !reached.has(other)) reached.set(other, depth + 1);
    });
  }
  return reached;
}

/** Pages shown under the filters and the time cursor, narrowed to the focus neighbourhood when set. */
export function computeVisible(
  graph: VaultGraph,
  derived: Derived,
  settings: GraphSettings,
  selected: string | null,
  time: number | null,
): Set<string> {
  const shown = pagesShown(derived, settings, selected, time);
  const reached = focusReach(graph, shown, settings, selected, time);
  return reached ? new Set(reached.keys()) : shown;
}

/**
 * The page whose neighbourhood stands out: the hovered one, else the selected one. A highlighted
 * tag or status takes the place of the selection on the whole graph, or an open page
 * would gray out the pages the highlight is about.
 */
export function focusOf(ctx: Pick<StyleContext, 'hovered' | 'selected' | 'settings' | 'visible'>): string | null {
  const { colorBy, emphasis, focusDepth } = ctx.settings;
  const emphasized = colorBy === 'emphasis' && emphasis.value !== null && focusDepth === 0;
  const focus = ctx.hovered ?? (emphasized ? null : ctx.selected);
  return focus !== null && ctx.visible.has(focus) ? focus : null;
}

/**
 * Whether the focus fades what is not joined to it. A neighbourhood of 1-3 hops is already
 * narrowed to the pages of the selected one, so there only the pointer fades the others.
 */
const focusFades = (ctx: StyleContext): boolean => ctx.hovered !== null || ctx.settings.focusDepth === 0;

/** The focus page and its neighbours through edges drawn under the filters and the time cursor. */
export function focusNeighbors(
  graph: VaultGraph,
  focus: string | null,
  visible: Set<string>,
  settings: GraphSettings,
  time: number | null,
): Set<string> {
  const near = new Set<string>();
  if (!focus || !visible.has(focus) || !graph.hasNode(focus)) return near;
  near.add(focus);
  graph.forEachEdge(focus, (_edge, attrs, source, target) => {
    const other = source === focus ? target : source;
    if (!visible.has(other)) return;
    const v = edgeVisibility(attrs, settings, time);
    if (v.typed || v.body) near.add(other);
  });
  return near;
}

/** A renderer's style context: the view's shared one plus its own hover. */
export function withHover(graph: VaultGraph, ctx: Omit<StyleContext, 'hovered' | 'near'>, hovered: string | null): StyleContext {
  return { ...ctx, hovered, near: focusNeighbors(graph, focusOf({ ...ctx, hovered }), ctx.visible, ctx.settings, ctx.time) };
}

export interface NodeLook {
  color: string;
  /** Show the label regardless of zoom. */
  forceLabel: boolean;
  /** Drawn faded, label hidden. */
  dimmed: boolean;
  sizeBoost: number;
  labelPrefix: string;
  z: number;
}

/** Final look of a visible node: base color, then recall lens, focus or time-travel emphasis. */
export function nodeLook(page: Page, ctx: StyleContext): NodeLook {
  const look: NodeLook = { color: baseColor(page, ctx), forceLabel: false, dimmed: false, sizeBoost: 0, labelPrefix: '', z: 1 };
  const focus = focusOf(ctx);
  if (ctx.highlight) {
    const ranks = ctx.highlight.ranks[page.id];
    if (ranks !== undefined) {
      look.labelPrefix = rankPrefix(ranks);
      look.forceLabel = 'query' in ctx.highlight || ctx.highlight.named;
      look.sizeBoost = 3;
      look.z = 3;
    } else {
      look.color = ctx.palette.dim;
      look.dimmed = true;
      look.z = 0;
    }
  } else if (focus && ctx.near.has(page.id)) {
    look.forceLabel = true;
    look.z = 2;
  } else if (focus && focusFades(ctx)) {
    look.color = ctx.palette.dim;
    look.dimmed = true;
    look.z = 0;
  } else if (ctx.settings.colorBy === 'emphasis' && ctx.settings.emphasis.value) {
    // The page open in the panel keeps its name, also when it is not one of those highlighted.
    if (page.id === ctx.selected) look.forceLabel = true;
    else if (!matchesEmphasis(page, ctx.settings)) {
      look.dimmed = true;
      look.z = 0;
    }
  }
  if (ctx.time !== null && !look.dimmed) {
    const born = ctx.derived.bornAt(page);
    if (born !== null && ctx.time - born <= newbornWindow(ctx.derived.timeRange)) {
      look.forceLabel = true;
      look.sizeBoost = Math.max(look.sizeBoost, 3);
      look.z = Math.max(look.z, 3);
    }
  }
  if (page.id === ctx.selected) {
    look.sizeBoost = Math.max(look.sizeBoost, 2);
    look.z = 4;
  }
  return look;
}

/** Color of a visible edge given the current focus / lens. */
export function edgeColor(
  attrs: EdgeAttrs,
  typed: boolean,
  source: string,
  target: string,
  ctx: StyleContext,
): { color: string; dimmed: boolean } {
  // Only the relations drawn decide the one-sided colour.
  const asym = drawnRelations(attrs, ctx.settings, ctx.time).some(isOneSided);
  let color = typed ? (ctx.settings.showAsymmetric && asym ? ctx.palette.status.warning : ctx.palette.typedEdge) : ctx.palette.bodyEdge;
  let dimmed = false;
  if (ctx.highlight) {
    if (ctx.highlight.ranks[source] === undefined || ctx.highlight.ranks[target] === undefined) dimmed = true;
  } else {
    const focus = focusOf(ctx);
    if (focus && focusFades(ctx) && source !== focus && target !== focus) dimmed = true;
  }
  if (dimmed) color = ctx.palette.dimEdge;
  return { color, dimmed };
}
