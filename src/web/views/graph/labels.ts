import { polygonContains } from 'd3';
import type { Point } from './regions.ts';

// Where the map writes: how a name breaks into lines, whether it fits in a cell, and one placement
// for all the labels, so that none covers another, a dot, or lies under a card.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The width of a text in the font it is drawn in. */
export type Measure = (text: string, font: string) => number;

const FAMILY = "system-ui, -apple-system, 'Segoe UI', sans-serif";
/** The fonts the map writes in, as a canvas and a style attribute take them. */
export const FONTS = {
  region: `700 16px ${FAMILY}`,
  regionCompact: `700 15px ${FAMILY}`,
  page: `600 13px ${FAMILY}`,
  ranked: `700 13px ${FAMILY}`,
  date: `500 11px ${FAMILY}`,
  title: `650 18px ${FAMILY}`,
  text: `400 14px ${FAMILY}`,
  note: `450 12px ${FAMILY}`,
  star: `500 12px ${FAMILY}`,
  starStrong: `600 12px ${FAMILY}`,
};

let pen: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

/** The width of a text as the browser draws it, remembered. */
export const measureText: Measure = (text, font) => {
  const key = `${font}|${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    pen ??= document.createElement('canvas').getContext('2d');
    if (pen) pen.font = font;
    width = pen?.measureText(text).width ?? 7 * text.length;
    if (widths.size > 20_000) widths.clear();
    widths.set(key, width);
  }
  return width;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-01-02-review` → `review` and `02 Jan 2026`: the date reads better under the name than in it. */
export function splitDate(name: string): { name: string; date: string | null } {
  const m = /^(\d{4})-(\d{2})-(\d{2})-(.+)$/.exec(name);
  const month = MONTHS[Number(m?.[2]) - 1];
  return m?.[4] && month ? { name: m[4], date: `${m[3]} ${month} ${m[1]}` } : { name, date: null };
}

/** A name in as few lines as fit in `width`, broken after its hyphens only; null when it takes more than `max` or a word is wider. */
export function breakName(name: string, width: number, max: number, font: string, measure: Measure): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (const word of name.split(/(?<=-)/)) {
    if (line && measure(line + word, font) <= width) {
      line += word;
      continue;
    }
    if (line) lines.push(line);
    if (measure(word, font) > width) return null;
    line = word;
  }
  lines.push(line);
  return lines.length <= max ? lines : null;
}

export interface NameLayout {
  lines: string[];
  date: string | null;
  w: number;
  h: number;
}

/** Line heights of a page's name and of the date under it. */
export const NAME_LINE = 16;
const DATE_LINE = 14;

/** A page's name in one, two and three lines, each as narrow as it gets; with its date first, then without when `plain` allows it. A `prefix` is its rank. */
export function nameLayouts(stem: string, plain: boolean, measure: Measure, prefix = ''): NameLayout[] {
  const { name, date } = splitDate(stem);
  const font = prefix ? FONTS.ranked : FONTS.page;
  const words = (prefix + name).split(/(?<=-)/);
  const spans = words.flatMap((_w, i) => words.slice(i).map((_v, j) => measure(words.slice(i, i + j + 1).join(''), font)));
  spans.sort((a, b) => a - b);
  const layouts: NameLayout[] = [];
  for (const max of [1, 2, 3]) {
    for (const width of spans) {
      const lines = breakName(prefix + name, width, max, font, measure);
      if (!lines) continue;
      if (lines.length === max) layouts.push({ lines, date: null, w: Math.ceil(width), h: lines.length * NAME_LINE });
      break;
    }
  }
  if (date === null) return layouts;
  const dateWidth = Math.ceil(measure(date, FONTS.date));
  const dated = layouts.map((l) => ({ ...l, date, w: Math.max(l.w, dateWidth), h: l.h + DATE_LINE }));
  return plain ? [...dated, ...layouts] : dated;
}

/** A text in lines of `width`, broken at its spaces; a word wider than that goes on in the next line, as the browser breaks it. */
export function breakText(text: string, width: number, font: string, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (line && measure(longer, font) > width) {
      lines.push(line);
      line = word;
    } else line = longer;
    while (line.length > 1 && measure(line, font) > width) {
      let fits = line.length - 1;
      while (fits > 1 && measure(line.slice(0, fits), font) > width) fits--;
      lines.push(line.slice(0, fits));
      line = line.slice(fits);
    }
  }
  return line ? [...lines, line] : lines;
}

/** Whether a box, with a margin around it, lies inside a cell. */
export function boxInside(ring: Point[], { x, y, w, h }: Box, margin = 0): boolean {
  const [left, right] = [x - margin, x + w + margin];
  const [top, bottom] = [y - margin, y + h + margin];
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  const edge: Point[] = [
    [left, top],
    [cx, top],
    [right, top],
    [right, cy],
    [right, bottom],
    [cx, bottom],
    [left, bottom],
    [left, cy],
  ];
  return edge.every((p) => polygonContains(ring, p));
}

export const overlaps = (a: Box, b: Box, gap = 0): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Whether a box lies in another. */
export const within = (a: Box, frame: Box): boolean =>
  a.x >= frame.x && a.y >= frame.y && a.x + a.w <= frame.x + frame.w && a.y + a.h <= frame.y + frame.h;

/** A box with `by` more on each side. */
export const grown = ({ x, y, w, h }: Box, by: number): Box => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

/** A line from the edge of a dot to its label. */
export type Leader = [Point, Point];

export interface Label {
  key: string;
  /** Where it may go, the best spot first; asked when its turn comes, once the dots are where the labels before it left them. */
  spots: () => Box[];
  /** Where else, when none of those will do. */
  far?: () => Box[];
  /** The line that joins it to its dot there, when it is not beside it. */
  line?: (spot: Box) => Leader | null;
  /** Width of the halo around its text, as clear of everything as the text is. */
  halo?: number;
  /** The page whose dot and marks it stands by. */
  own?: string;
  /** Where that dot is once this is written there. From then on it stays. */
  settle?: (spot: Box) => Place | null;
  /** Left out when this other label, which says the same, is there. */
  unless?: string | undefined;
  /** When no spot is free, goes over dots that can step aside, as few as it can. */
  pushes?: boolean;
  /** Written in any case: when nothing else is left, over as few dots as it can. */
  must?: boolean;
  /** One of many alike: only so many of these are written. */
  counted?: boolean;
}

/** A dot somewhere, and what it covers there with its marks. */
export interface Place {
  at: Point;
  boxes: Box[];
}

export interface Obstacle {
  boxes: Box[];
  /** The page whose dot and marks it is; none for a card. */
  of?: string;
  /** The closest place clear of all these texts and lines, if it can step aside. */
  dodge?: ((texts: Box[], lines: Leader[]) => Place | null) | undefined;
  /** Never covered, not even by a label that must be written: a card, or the page all is about. */
  firm?: boolean;
  /** Where it went, when a label moved it. */
  at?: Point;
}

/** Distance the labels keep from one another. */
export const GAP = 4;
/** Dots that one label may move aside. */
const MOST_MOVED = 5;
/** Distance of a line from the dots it is not about. */
export const LINE_GAP = 2;

export interface Placement {
  placed: ReadonlyMap<string, Box>;
  add: (labels: Label[]) => void;
}

/**
 * The spot of each label that finds one, the first labels served first: inside the frame, clear of
 * the labels already placed and of every obstacle, where it is or where it stepped aside to. A
 * label without such a spot is not written at all, unless it must be.
 */
export function placement(
  obstacles: Obstacle[],
  frame: Box,
  { gap = GAP, most = Infinity }: { gap?: number; most?: number } = {},
): Placement {
  const placed = new Map<string, Box>();
  const taken: Box[] = [];
  const lines: Leader[] = [];
  let counted = 0;

  const best = ({ halo = 0, own, pushes, must, line: lineTo }: Label, spots: Box[]) => {
    const inFrame = spots.filter((spot) => within(spot, frame)).map((spot) => ({ spot, line: lineTo?.(spot) ?? null }));
    if (inFrame.length === 0) return null;
    // Only what is around its spots can be in the way.
    const reach = grown(union(inFrame), halo + gap + LINE_GAP);
    const others = obstacles.filter((o) => (own === undefined || o.of !== own) && o.boxes.some((b) => overlaps(b, reach)));
    const boxes = others.flatMap((of) => of.boxes.map((box) => ({ box, of })));
    const texts = taken.filter((text) => overlaps(text, reach));
    let found: Found | null = null;
    let last: { covers: number; found: Found } | null = null;
    for (const { spot, line } of inFrame) {
      const text = grown(spot, halo);
      if (texts.some((other) => overlaps(text, other, gap) || (line && meets(line, other)))) continue;
      if (lines.some((other) => meets(other, text))) continue;
      // As many dots as make this spot useless: more than the best one has, or than can be asked to move.
      const enough = !pushes ? 1 : (found?.moves.length ?? (must ? Math.max(last?.covers ?? Infinity, MOST_MOVED + 1) : MOST_MOVED + 1));
      const hit: Obstacle[] = [];
      for (const { box, of } of boxes) {
        if (!overlaps(text, box) && !(line && (of.of === undefined ? meets(line, box) : tooClose(line, box)))) continue;
        if (hit.at(-1) !== of) hit.push(of);
        if (hit.length >= enough) break;
      }
      if (hit.length === 0) return { spot, line, moves: [] };
      if (hit.length >= enough) continue;
      if (must && hit.length < (last?.covers ?? Infinity) && !hit.some((o) => o.firm))
        last = { covers: hit.length, found: { spot, line, moves: [] } };
      if (hit.length > MOST_MOVED || hit.some((o) => !o.dodge)) continue;
      const moves: [Obstacle, Place][] = [];
      for (const o of hit) {
        const place = o.dodge?.([...taken, text], line ? [...lines, line] : lines);
        if (!place) break;
        moves.push([o, place]);
      }
      if (moves.length === hit.length) found = { spot, line, moves };
    }
    return found ?? last?.found ?? null;
  };

  const add = (labels: Label[]): void => {
    for (const label of labels) {
      const { key, halo = 0, own, unless } = label;
      if (placed.has(key) || (unless !== undefined && placed.has(unless)) || (label.counted && counted >= most)) continue;
      const found = best(label, label.spots()) ?? (label.far ? best(label, label.far()) : null);
      if (!found) continue;
      const { spot, line, moves } = found;
      placed.set(key, spot);
      taken.push(grown(spot, halo));
      if (line) lines.push(line);
      for (const [obstacle, place] of moves) Object.assign(obstacle, place);
      const mine = own === undefined ? undefined : obstacles.find((o) => o.of === own);
      if (mine) Object.assign(mine, label.settle?.(spot), { dodge: undefined });
      if (label.counted) counted++;
    }
  };
  return { placed, add };
}

interface Found {
  spot: Box;
  line: Leader | null;
  /** The dots that step aside, and where to. */
  moves: [Obstacle, Place][];
}

/** One round of labels among obstacles that stay where they are. */
export function placeLabels(labels: Label[], obstacles: Obstacle[], frame: Box, options?: { gap?: number; most?: number }) {
  const { placed, add } = placement(obstacles, frame, options);
  add(labels);
  return placed;
}

/** The box around all the spots and their lines. */
function union(spots: { spot: Box; line: Leader | null }[]): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { spot, line } of spots) {
    const [x, y] = line?.[0] ?? [spot.x, spot.y];
    left = Math.min(left, spot.x, x);
    top = Math.min(top, spot.y, y);
    right = Math.max(right, spot.x + spot.w, x);
    bottom = Math.max(bottom, spot.y + spot.h, y);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Whether a line and a box are apart already along one side of the screen. */
const apart = ([[ax, ay], [bx, by]]: Leader, { x, y, w, h }: Box, gap: number): boolean =>
  Math.max(ax, bx) < x - gap || Math.min(ax, bx) > x + w + gap || Math.max(ay, by) < y - gap || Math.min(ay, by) > y + h + gap;

const meets = (line: Leader, box: Box): boolean => !apart(line, box, 0) && clip(line, box).length > 0;

/** Whether a line would seem to be about the dot in a box it passes by. */
export const tooClose = (line: Leader, box: Box): boolean =>
  !apart(line, box, LINE_GAP) && toLine([box.x + box.w / 2, box.y + box.h / 2], line) < Math.max(box.w, box.h) / 2 + LINE_GAP;

/** Distance of a point from a stretch of line. */
function toLine([x, y]: Point, [[ax, ay], [bx, by]]: Leader): number {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}

/** A box, and how far it had to go from its best place. */
export interface Spot extends Box {
  away: number;
}

/** The shifts of a label within 60 pixels, in steps of six, the smallest first. */
const SHIFTS = Array.from({ length: 21 }, (_v, i) => i - 10)
  .flatMap((i, _n, steps) => steps.map((j) => ({ dx: 6 * i, dy: 6 * j, away: 6 * Math.hypot(i, j) })))
  .filter(({ away }) => away <= 60)
  .sort((a, b) => a.away - b.away || a.dy - b.dy || a.dx - b.dx);

/**
 * The spots of a text around a dot, in each of its shapes: under it, over it, to the right, to the
 * left, then shifted, `clear` of the dot and further than `from` but not than `reach`; the closest first.
 */
export function spotsAround([x, y]: Point, radius: number, shapes: Size[], reach: number, clear = 2, from = -1): Spot[] {
  const near = radius + 4;
  const dot = { x: x - radius, y: y - radius, w: 2 * radius, h: 2 * radius };
  const spots: Spot[] = [];
  for (const { dx, dy, away } of SHIFTS) {
    if (away <= from) continue;
    if (away > reach) break;
    for (const { w, h } of shapes)
      for (const side of SIDES) {
        const spot: Spot = {
          x: x + dx + (side === 'right' ? near : side === 'left' ? -near - w : -w / 2),
          y: y + dy + (side === 'under' ? near : side === 'over' ? -near - h : -h / 2),
          w,
          h,
          away,
        };
        if (away === 0 || !overlaps(spot, dot, clear)) spots.push(spot);
      }
  }
  return spots;
}
const SIDES = ['under', 'over', 'right', 'left'] as const;
type Size = Pick<Box, 'w' | 'h'>;

/** The part of a cell inside a box (Sutherland-Hodgman). */
export function clip(ring: Point[], { x, y, w, h }: Box): Point[] {
  const sides: { inside: (p: Point) => boolean; cut: (a: Point, b: Point) => Point }[] = [
    { inside: (p) => p[0] >= x, cut: (a, b) => atX(a, b, x) },
    { inside: (p) => p[0] <= x + w, cut: (a, b) => atX(a, b, x + w) },
    { inside: (p) => p[1] >= y, cut: (a, b) => atY(a, b, y) },
    { inside: (p) => p[1] <= y + h, cut: (a, b) => atY(a, b, y + h) },
  ];
  return sides.reduce<Point[]>(
    (points, { inside, cut }) =>
      points.flatMap((p, i) => {
        const before = points.at(i - 1) ?? p;
        if (inside(p)) return inside(before) ? [p] : [cut(before, p), p];
        return inside(before) ? [cut(before, p)] : [];
      }),
    ring,
  );
}

const atX = (a: Point, b: Point, x: number): Point => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
const atY = (a: Point, b: Point, y: number): Point => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
