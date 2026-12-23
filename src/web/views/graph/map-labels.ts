import type { Page } from '../../../shared/model.ts';
import { daysAgo, formatNumber, plural, shortLabel } from '../../app/format.ts';
import {
  type Box,
  boxInside,
  breakName,
  breakText,
  clip,
  FONTS,
  type Label,
  type Leader,
  type Measure,
  GAP,
  grown,
  type NameLayout,
  nameLayouts,
  type Obstacle,
  overlaps,
  type Place,
  placement,
  type Spot,
  splitDate,
  spotsAround,
  tooClose,
  within,
} from './labels.ts';
import { bookmarkBox, bookmarkSmall, dotRadius, type Level, type MapContext, RING } from './map-look.ts';
import { type Cell, hubOf, outlineOf, type Point, type Region, type RegionMap } from './regions.ts';
import { rankPrefix } from './style.ts';

// What is written on the map at one moment: one placement for the names of the regions, the names
// of the pages and the blocks to read, each kept clear of the dots, the marks and the cards.

export interface MapView {
  k: number;
  apply: (point: Point) => Point;
}

export interface NameOnMap {
  page: string;
  layout: NameLayout;
  box: Box;
  /** In its own cell, under its dot, rather than over the map. */
  inside: boolean;
  /** From the name to its dot, when it had to move away from it. */
  leader: Leader | null;
}

export interface TitleOnMap {
  region: Region;
  lines: string[];
  box: Box;
  /** From the title to its hub, when it had to move away from it. */
  leader: Leader | null;
}

export interface BlockOnMap {
  page: Page;
  box: Box;
  description: string[];
  /** The description goes on in the panel. */
  cut: boolean;
}

export interface MapLabels {
  names: NameOnMap[];
  titles: TitleOnMap[];
  blocks: BlockOnMap[];
  /** Where each dot is on screen, and its radius: names lift it to make room under it. */
  dots: Map<string, { at: Point; r: number }>;
  /** What the page under the resting pointer is, beside its cell. */
  preview: Preview | null;
}

export interface LabelInput {
  map: RegionMap;
  ctx: MapContext;
  view: MapView;
  level: Level;
  /** The part of the screen that is free for the map, and the cards that lie over it. */
  frame: Box;
  cards: Box[];
  compact: boolean;
  measure: Measure;
  hovered: string | null;
  /** The page to preview, and where its preview may go. */
  dwelled: string | null;
  previewFrame: Box;
  selected: string | null;
  /** Pages joined to the selected or dwelled one, the closest first. */
  neighbors: string[];
  /** A region framed as a whole names its pages even below the scale for it. */
  framed: number | null;
  /** Only these regions keep their title (a tie between two of them is open). */
  regions: ReadonlySet<number> | null;
  strengthOf: (page: string) => number;
  /** The marks drawn at the dot of a page. */
  marksOf: (page: string) => { ring: boolean; bookmark: boolean };
}

/** Names of neighbours written over the whole map at most. */
const NEIGHBORS_NAMED = 8;
export const TITLE_LINE = 18;
const TITLE_WIDTH = 184;
/** How far a name may go from its best place by the dot, a region's, and that of the selected page; past the first, a line joins the two. */
const NAME_REACH = 18;
const TITLE_REACH = 36;
const SELECTED_REACH = 60;
/** The halos drawn around the texts (app.css), which hide what is under them as the texts do. */
const HALO = { page: 2, region: 2.5 };
/** Room around the name of the selected page, which stands on a plate. */
const PLATE = { x: 7, y: 4 };
/** Room between a dot and the name under it. */
const UNDER = 3;

export function mapLabels(input: LabelInput): MapLabels {
  const { map, ctx, view, level, frame, cards, compact, measure, hovered, selected, neighbors, framed, regions, strengthOf, marksOf } =
    input;
  const { derived, highlight, reach, time } = ctx;
  const active = (id: string): boolean => ctx.visible.has(id);
  const onScreen = [...map.cells.values()].filter((c) => {
    const [x, y] = view.apply(c.center);
    const room = 2 * c.room * view.k + 60;
    return x > -room && y > -room && x < frame.x + frame.w + room && y < frame.y + frame.h + room;
  });

  const dots = new Map<string, { at: Point; r: number }>();
  const outlines = new Map<string, Point[]>();
  const outlineOn = (cell: Cell): Point[] => {
    const ring = outlines.get(cell.page) ?? outlineOf(cell).map(view.apply);
    outlines.set(cell.page, ring);
    return ring;
  };
  for (const cell of onScreen) {
    const close = level !== 'vault' || cell.region === framed;
    dots.set(cell.page, { at: view.apply(cell.center), r: dotRadius(derived.inbound.get(cell.page) ?? 0, cell.room * view.k, close) });
  }

  // What is drawn at a dot: itself or its ring, and its bookmark.
  const edgeOf = (id: string, r: number): number => r + (marksOf(id).ring ? RING : 0);
  const bookmarkOf = (id: string, at: Point): Box | null => {
    const dot = dots.get(id);
    if (!dot || !marksOf(id).bookmark) return null;
    const box = bookmarkBox(dot.r, bookmarkSmall((map.cells.get(id)?.room ?? 0) * view.k));
    return grown({ ...box, x: at[0] + box.x, y: at[1] + box.y }, 0.5);
  };
  const placeAt = (id: string, r: number, at: Point): Place => ({
    at,
    boxes: [around(at, edgeOf(id, r)), bookmarkOf(id, at) ?? []].flat(),
  });

  const blocks: BlockOnMap[] = [];
  if (level === 'page')
    for (const cell of onScreen) {
      const page = derived.pageById.get(cell.page);
      if (!page || !active(cell.page)) continue;
      const block = readingBlock(page, pageNotes(page, ctx), clip(outlineOn(cell), frame), cards, measure);
      if (block) blocks.push(block);
    }
  const read = new Set(blocks.map((b) => b.page.id));

  const plateOf = (id: string): { x: number; y: number } => (id === selected ? PLATE : { x: 0, y: 0 });

  // A name in its own cell, under the dot, which it lifts so that the two sit in the middle together.
  const layouts = new Map<string, NameLayout[]>();
  const layoutsOf = (id: string): NameLayout[] => {
    const list =
      layouts.get(id) ?? nameLayouts(shortLabel(id), plainNameTells(map, id), measure, highlight ? rankPrefix(highlight.ranks[id]) : '');
    layouts.set(id, list);
    return list;
  };
  const insideOf = (cell: Cell): { layout: NameLayout; box: Box; lift: number } | null => {
    const dot = dots.get(cell.page);
    if (!dot) return null;
    const [x, y] = view.apply(cell.center);
    const edge = edgeOf(cell.page, dot.r);
    const top = 2 * edge + UNDER;
    const plate = plateOf(cell.page);
    for (const layout of layoutsOf(cell.page)) {
      const [w, text] = [layout.w + 2 * plate.x, layout.h + 2 * plate.y];
      const h = top + text;
      if (boxInside(outlineOn(cell), { x: x - w / 2, y: y - h / 2, w, h }, 4))
        return { layout, box: { x: x - w / 2, y: y - h / 2 + top, w, h: text }, lift: h / 2 - edge };
    }
    return null;
  };
  const inside = new Map<string, NonNullable<ReturnType<typeof insideOf>>>();
  for (const cell of onScreen) {
    if (read.has(cell.page) || !active(cell.page) || strengthOf(cell.page) < 0.2) continue;
    const fit = level !== 'vault' || cell.region === framed ? insideOf(cell) : null;
    if (fit) inside.set(cell.page, fit);
  }

  // Who comes first: the selected page, the one under the pointer and its preview, the hits by
  // rank, the pages born in a replay's last days, the regions, the neighbours, then every name
  // with room.
  const first = [selected, hovered].filter((id): id is string => id !== null && active(id));
  const hits =
    highlight && 'query' in highlight
      ? Object.entries(highlight.ranks)
          .sort((a, b) => (a[1][0] ?? 0) - (b[1][0] ?? 0))
          .map(([id]) => id)
      : [];
  const newborn = time === null ? [] : onScreen.map((c) => c.page).filter((id) => bornLately(ctx, id));

  // Every dot in sight is in the way of the names. It leaves its place in the middle of the cell
  // only to go up, for a name under it, or aside, inside its cell, for one that has to go over it.
  const inTheWay = new Map<string, Obstacle>();
  for (const [id, { at, r }] of dots) {
    if (!active(id) || read.has(id)) continue;
    const lift = inside.get(id)?.lift;
    const lifted = lift === undefined ? [] : placeAt(id, r, [at[0], at[1] - lift]).boxes;
    inTheWay.set(id, { of: id, boxes: [...placeAt(id, r, at).boxes, ...lifted], dodge: stepper(id), firm: id === hovered });
  }
  /** Takes a dot to the closest place where it, its ring and its bookmark are clear, and still in the cell they are about. */
  function stepper(id: string): NonNullable<Obstacle['dodge']> {
    let steps: Point[] | null = null;
    return (texts, lines) => {
      const [cell, dot] = [map.cells.get(id), dots.get(id)];
      if (!cell || !dot) return null;
      const here = placeAt(id, dot.r, dot.at);
      steps ??= stepsIn(cell, view.k, placeAt(id, dot.r, [0, 0]).boxes);
      if (steps.length === 0) return null;
      const around = boundsOf(outlineOn(cell));
      // Nor does it go under a card.
      const close = [...texts, ...cards].filter((box) => overlaps(box, around));
      for (const [dx, dy] of steps) {
        const boxes = here.boxes.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
        if (boxes.every((b) => !close.some((text) => overlaps(text, b)) && !lines.some((line) => tooClose(line, b))))
          return { at: [dot.at[0] + dx, dot.at[1] + dy], boxes };
      }
      return null;
    };
  }
  /** Where a dot is by now. */
  const dotOf = (id: string): { at: Point; r: number } | undefined => {
    const dot = dots.get(id);
    return dot && { at: inTheWay.get(id)?.at ?? dot.at, r: dot.r };
  };
  const leaderOf = (id: string, spot: Box): Leader | null => {
    const dot = dotOf(id);
    return dot && (spot as Spot).away > NAME_REACH ? leaderTo(dot.at, edgeOf(id, dot.r), spot) : null;
  };
  const settle = (id: string): Place | null => {
    const dot = dotOf(id);
    return dot ? placeAt(id, dot.r, dot.at) : null;
  };
  /** The spots around a dot that leave its own marks in sight. */
  const beside = (id: string, shapes: { w: number; h: number }[], reach: number, halo: number, from?: number): Spot[] => {
    const dot = dotOf(id);
    if (!dot) return [];
    const mark = bookmarkOf(id, dot.at);
    const spots = spotsAround(dot.at, edgeOf(id, dot.r), shapes, reach, Math.max(2, halo), from);
    return mark ? spots.filter((spot) => !overlaps(spot, mark, halo)) : spots;
  };
  const own = (id: string): Label | null => {
    if (!dots.has(id) || read.has(id) || !active(id)) return null;
    const plate = plateOf(id);
    const halo = id === selected ? 0 : HALO.page;
    const shapes = layoutsOf(id)
      .slice(0, level === 'vault' ? 2 : 3)
      .map(({ w, h }) => ({ w: w + 2 * plate.x, h: h + 2 * plate.y }));
    const by = (reach: number, from?: number): Spot[] => beside(id, shapes, reach, halo, from);
    /** Its spot in the cell, unless the dot had to step aside. */
    const inCell = (): Box[] => (inTheWay.get(id)?.at ? [] : [inside.get(id)?.box ?? []].flat());
    return {
      key: id,
      spots: () => [...inCell(), ...by(NAME_REACH)],
      // The page that is open is named next to its cell too, before its name covers a neighbour or is left out.
      ...(id === selected ? { far: () => by(SELECTED_REACH, NAME_REACH), line: (spot: Box) => leaderOf(id, spot) } : {}),
      settle: (spot) => {
        const [fit, dot] = [inside.get(id), dots.get(id)];
        return fit && dot && spot === fit.box ? placeAt(id, dot.r, [dot.at[0], dot.at[1] - fit.lift]) : settle(id);
      },
      halo,
      own: id,
      pushes: first.includes(id),
    };
  };

  // Without the names of its regions the map says nothing: with nothing else to tell they are
  // written in any case, while a page, a focus, a recall, a tie or a replay leaves out those without room.
  const atRest = selected === null && !reach && time === null && !highlight && !regions;
  const titles = new Map<string, { region: Region; shapes: TitleShape[]; hub: string }>();
  const titleOf = new Map<string, string>(); // hub → the title of its region
  const titleLabels =
    level === 'vault'
      ? map.regions.flatMap((region): Label[] => {
          if (regions && !regions.has(region.id)) return [];
          if (region.id === framed || !region.pages.some((id) => ctx.shown.has(id))) return [];
          // At its hub or nowhere: by another page it would read as the name of that one.
          const hub = hubOf(region.pages);
          if (!dots.has(hub) || !isBorn(ctx, hub)) return [];
          const font = compact ? FONTS.regionCompact : FONTS.region;
          const shapes = titleShapes(region.name, font, measure);
          const spots = (): Spot[] =>
            beside(hub, shapes, TITLE_REACH, HALO.region).filter(
              (spot) => !reach || ![...reach.keys()].some((id) => touches(dots.get(id), spot)),
            );
          const key = `region ${region.id}`;
          titles.set(key, { region, shapes, hub });
          titleOf.set(hub, key);
          // Not twice, on the page and on its region, which would read as two things.
          const line = (spot: Box): Leader | null => leaderOf(hub, spot);
          return [{ key, spots, line, halo: HALO.region, own: hub, settle: () => settle(hub), unless: hub, pushes: true, must: atRest }];
        })
      : [];

  const obstacles: Obstacle[] = [...cards, ...blocks.map(({ box }) => box)].map((box) => ({ boxes: [box], firm: true }));
  obstacles.push(...inTheWay.values());
  const { placed, add } = placement(obstacles, frame, { most: NEIGHBORS_NAMED });

  // The preview goes beside the names it must not cover; the others go around it.
  add(first.map(own).filter((l) => l !== null));
  const chosen = selected === null ? undefined : placed.get(selected);
  const preview = previewOf(input, read, outlineOn, placed, selected !== null && chosen ? leaderOf(selected, chosen) : null);
  if (preview) obstacles.push({ boxes: [grown(preview.box, GAP)], firm: true });

  // A neighbour that names its region is read there already: its own name would say it twice.
  const near = [...neighbors.filter((id) => !titleOf.has(id)), ...neighbors.filter((id) => titleOf.has(id))];
  const all = [
    ...[...hits, ...newborn].map(own),
    ...titleLabels,
    ...near.map((id) => {
      const label = own(id);
      return label && { ...label, unless: titleOf.get(id), counted: level === 'vault' };
    }),
    ...[...inside].map(([id, { box }]): Label | null => {
      const label = own(id);
      return label && { ...label, spots: () => (inTheWay.get(id)?.at ? [] : [box]) };
    }),
  ];
  add(all.filter((l) => l !== null));

  const names: NameOnMap[] = [];
  const titled: TitleOnMap[] = [];
  for (const [key, box] of placed) {
    const title = titles.get(key);
    if (title) {
      const { region, shapes, hub } = title;
      const lines = shapes.find(({ w, h }) => w === box.w && h === box.h)?.lines ?? [region.name];
      titled.push({ region, lines, box, leader: leaderOf(hub, box) });
      continue;
    }
    const fit = inside.get(key);
    if (fit && fit.box === box) {
      names.push({ page: key, layout: fit.layout, box, inside: true, leader: null });
      continue;
    }
    const plate = plateOf(key);
    const layout = layoutsOf(key).find((l) => l.w + 2 * plate.x === box.w && l.h + 2 * plate.y === box.h);
    if (layout) names.push({ page: key, layout, box, inside: false, leader: leaderOf(key, box) });
  }
  for (const [id, { at }] of inTheWay) {
    const dot = dots.get(id);
    if (dot && at) dots.set(id, { ...dot, at });
  }
  for (const id of read) dots.delete(id);
  return { names, titles: titled, blocks, dots, preview };
}

interface TitleShape {
  lines: string[];
  w: number;
  h: number;
}

/** A region's name on one line, two and three, for the room there is around its hub. */
function titleShapes(name: string, font: string, measure: Measure): TitleShape[] {
  const widths = [TITLE_WIDTH, ...[2, 3].map((n) => Math.max(measure(name, font) / n, 56))];
  const shapes = new Map<number, TitleShape>();
  for (const width of widths)
    for (const room of [width, width * 1.25, width * 1.5]) {
      const lines = breakName(name, Math.min(TITLE_WIDTH, room), 3, font, measure);
      if (!lines || shapes.has(lines.length)) continue;
      shapes.set(lines.length, { lines, w: Math.max(...lines.map((l) => Math.ceil(measure(l, font)))), h: lines.length * TITLE_LINE });
    }
  if (shapes.size > 0) return [...shapes.values()];
  return [{ lines: [name], w: Math.min(TITLE_WIDTH, Math.ceil(measure(name, font))), h: TITLE_LINE }];
}

/** The preview of the page the pointer rests on, unless it is there to read already. */
function previewOf(
  { map, ctx, dwelled, previewFrame, cards, measure, selected }: LabelInput,
  read: ReadonlySet<string>,
  outlineOn: (cell: Cell) => Point[],
  names: ReadonlyMap<string, Box>,
  /** From the name of the selected page to its dot. */
  leader: Leader | null,
): Preview | null {
  const page = dwelled === null || read.has(dwelled) ? undefined : ctx.derived.pageById.get(dwelled);
  const cell = page && map.cells.get(page.id);
  if (!page || !cell) return null;
  const thread = ctx.time === null && ctx.threads.has(page.id);
  const other = selected === null || selected === page.id ? undefined : names.get(selected);
  return {
    page,
    ...placePreview(
      boundsOf(outlineOn(cell)),
      names.get(page.id) ?? null,
      previewFrame,
      previewHeights(page, pageNotes(page, ctx), thread, measure),
      [...cards, ...(other ? [other] : []), ...(other && leader ? [boundsOf(leader)] : [])],
    ),
  };
}

function boundsOf(ring: Point[]): Box {
  const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** A line from the edge of a dot to a label. */
function leaderTo(at: Point, edge: number, box: Box): Leader {
  const to = nearest(at, box);
  const k = edge / Math.max(edge, Math.hypot(to[0] - at[0], to[1] - at[1]));
  return [[at[0] + (to[0] - at[0]) * k, at[1] + (to[1] - at[1]) * k], to];
}

/** Where a covered dot may step to: up to 30 pixels away, the closest first. */
const STEPS: Point[] = Array.from({ length: 21 * 21 }, (_v, i): Point => [3 * ((i % 21) - 10), 3 * (Math.floor(i / 21) - 10)])
  .filter(([dx, dy]) => Math.hypot(dx, dy) <= 30)
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

/** The steps last found for a cell, and the scale and the marks they are for: they stay as they are while the map is dragged. */
const stepsFound = new WeakMap<Cell, { of: string; steps: Point[] }>();

/** The steps after which a dot and its marks, given around it, are still all in the cell they are about. */
function stepsIn(cell: Cell, k: number, marks: Box[]): Point[] {
  const of = `${k} ${marks.map(({ x, y, w }) => `${x} ${y} ${w}`).join()}`;
  const found = stepsFound.get(cell);
  if (found?.of === of) return found.steps;
  const ring = outlineOf(cell).map(([x, y]): Point => [(x - cell.center[0]) * k, (y - cell.center[1]) * k]);
  const bounds = boundsOf(ring);
  const steps = STEPS.filter(([dx, dy]) => {
    const moved = marks.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
    return moved.every((b) => within(b, bounds)) && moved.every((b) => boxInside(ring, b));
  });
  stepsFound.set(cell, { of, steps });
  return steps;
}

const around = ([x, y]: Point, r: number): Box => ({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });
const touches = (dot: { at: Point; r: number } | undefined, box: Box): boolean => !!dot && overlaps(around(dot.at, dot.r), box, 6);
const nearest = ([x, y]: Point, b: Box): Point => [Math.max(b.x, Math.min(b.x + b.w, x)), Math.max(b.y, Math.min(b.y + b.h, y))];

/** Days before the cursor of a replay in which a page still counts as new. */
const NEW_DAYS = 7;
export function bornLately(ctx: Pick<MapContext, 'derived' | 'time'>, id: string): boolean {
  const page = ctx.derived.pageById.get(id);
  const born = page && ctx.derived.bornAt(page);
  return ctx.time !== null && typeof born === 'number' && born <= ctx.time && ctx.time - born < NEW_DAYS * 86_400_000;
}

/** Whether a page exists already at the cursor of a replay. */
function isBorn({ derived, time }: Pick<MapContext, 'derived' | 'time'>, id: string): boolean {
  const page = derived.pageById.get(id);
  const born = page && derived.bornAt(page);
  return time === null || typeof born !== 'number' || born <= time;
}

/** Whether a dated page's name without its date still names one page of the region. */
function plainNameTells(map: RegionMap, id: string): boolean {
  const name = splitDate(shortLabel(id)).name;
  const region = map.regions[map.cells.get(id)?.region ?? -1];
  return (region?.pages.filter((p) => splitDate(shortLabel(p)).name === name).length ?? 0) <= 1;
}

const BLOCK_WIDTHS = [320, 290, 260, 230, 200, 170];
const BLOCK_PADDING = 12;
/** Heights of a block's parts: kind and status, a line of the title, of the description, of the notes, and the button. */
export const BLOCK = { kicker: 18, title: 22, text: 20, note: 16, button: 22 };

/** Second-hand facts of a page, one line where there is room. */
export const pageNotes = (page: Page, ctx: Pick<MapContext, 'derived'>): string => {
  const { derived } = ctx;
  const incoming = derived.inbound.get(page.id) ?? 0;
  const outgoing = new Set([
    ...(derived.linksFrom.get(page.id) ?? []).map((l) => l.target),
    ...(derived.relationsOf.get(page.id) ?? []).flatMap((r) =>
      r.from === page.id ? (r.declaredOnFrom ? [r.to] : []) : r.declaredOnTo ? [r.from] : [],
    ),
  ]).size;
  return `Updated ${daysAgo(derived.ageDays(page))} · ${formatNumber(incoming)} incoming · ${formatNumber(outgoing)} outgoing`;
};

/** Lines a title takes: broken at its spaces, or after its hyphens when it is a file name. */
const titleLines = (title: string, width: number, measure: Measure): number =>
  title.includes(' ')
    ? breakText(title, width, FONTS.title, measure).length
    : (breakName(title, width, 9, FONTS.title, measure)?.length ?? Math.ceil(measure(title, FONTS.title) / width));

/** A page to read inside the visible part of its cell: with all its description if that fits, else with less of it. */
function readingBlock(page: Page, notes: string, ring: Point[], cards: Box[], measure: Measure): BlockOnMap | null {
  if (ring.length < 3) return null;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  if (width < (BLOCK_WIDTHS.at(-1) ?? 0)) return null;
  for (const most of [Infinity, 4, 2, 0])
    for (const w of BLOCK_WIDTHS) {
      const text = w - 2 * BLOCK_PADDING;
      const title = titleLines(page.title, text, measure);
      const lines = page.description ? breakText(page.description, text, FONTS.text, measure) : [];
      const description = lines.slice(0, most);
      const cut = description.length < lines.length;
      const h =
        2 * BLOCK_PADDING +
        BLOCK.kicker +
        title * BLOCK.title +
        (description.length ? 6 + description.length * BLOCK.text : 0) +
        6 +
        breakText(notes, text, FONTS.note, measure).length * BLOCK.note +
        (cut ? BLOCK.button : 0);
      for (const [fx, fy] of SPOTS) {
        const box = { x: left + (width - w) * fx, y: top + (height - h) * fy, w, h };
        if (boxInside(ring, box, 2) && cards.every((c) => !overlaps(box, c, 4))) return { page, box, description, cut };
      }
    }
  return null;
}

/** Shares of the free room on each side to try for a block: the middle first. */
const SPOTS = [0.5, 0.35, 0.65, 0.2, 0.8].flatMap((fy) => [0.5, 0.35, 0.65].map((fx) => [fx, fy] as const));

export interface Preview {
  page: Page;
  box: Box;
  /** Without the description, where there is no room for it. */
  brief: boolean;
}

const PREVIEW_WIDTH = 288;
const PREVIEW_BRIEF = 210;

/**
 * Beside the cell, on the side with the most room, clear of the cell and of the page's name, and
 * of the boxes to `avoid` when there is a side that is.
 */
export function placePreview(
  cell: Box,
  name: Box | null,
  frame: Box,
  heights: { full: number; brief: number },
  avoid: Box[] = [],
): Omit<Preview, 'page'> {
  const taken = name ? union(cell, name) : cell;
  const sides = (w: number, h: number): Box[] => {
    const y = clamp(cell.y + cell.h / 2 - h / 2, frame.y, frame.y + frame.h - h);
    const x = clamp(cell.x + cell.w / 2 - w / 2, frame.x, frame.x + frame.w - w);
    const all = [
      { box: { x: taken.x + taken.w + 12, y, w, h }, slack: frame.x + frame.w - (taken.x + taken.w + 12 + w) },
      { box: { x: taken.x - 12 - w, y, w, h }, slack: taken.x - 12 - w - frame.x },
      { box: { x, y: taken.y + taken.h + 12, w, h }, slack: frame.y + frame.h - (taken.y + taken.h + 12 + h) },
      { box: { x, y: taken.y - 12 - h, w, h }, slack: taken.y - 12 - h - frame.y },
    ];
    return all
      .filter(({ slack }) => slack >= 0)
      .sort((a, b) => b.slack - a.slack)
      .map(({ box }) => box);
  };
  const full = sides(PREVIEW_WIDTH, heights.full);
  const brief = sides(PREVIEW_BRIEF, heights.brief);
  const clear = (box: Box): boolean => avoid.every((other) => !overlaps(box, other, GAP));
  const box = full.find(clear) ?? brief.find(clear) ?? full[0] ?? brief[0] ?? { ...frame, w: PREVIEW_BRIEF, h: heights.brief };
  return { box, brief: !full.includes(box) };
}

const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(Math.max(low, high), v));
const union = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** The room a preview needs for a page, with three lines of its description and without. */
export function previewHeights(page: Page, notes: string, thread: boolean, measure: Measure): { full: number; brief: number } {
  const lines = (text: string, w: number, font: string): number => breakText(text, w, font, measure).length;
  const of = (w: number, description: number): number =>
    24 + 16 + titleLines(page.title, w, measure) * 20 + description * 18 + (description ? 6 : 0) + 6 + lines(notes, w, FONTS.note) * 16;
  const description = page.description ? Math.min(3, lines(page.description, PREVIEW_WIDTH - 24, FONTS.text)) : 0;
  return { full: of(PREVIEW_WIDTH - 24, description) + (thread ? 56 : 0), brief: of(PREVIEW_BRIEF - 24, 0) };
}

export const threadNote = (items: number): string => `In ${plural(items, 'open thread')}`;
