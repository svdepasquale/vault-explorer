import { Delaunay, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3';
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import type { Derived } from '../../app/derived.ts';
import { shortLabel } from '../../app/format.ts';
import { hash01, type VaultGraph } from './build.ts';

// The map view's geometry: the vault's pages grouped by their links, each group a region, each
// page a cell of it. The idea is the atlas of cattanisimone/memini; the method is GMap's
// (Gansner, Hu, Kobourov 2010): place the groups, place the pages, and let the Voronoi cells of
// the pages, merged by group, draw the borders. All of it is a function of the links alone:
// filters and time travel only choose which cells are drawn.

export type Point = [number, number];

export interface Region {
  id: number;
  /** Its most connected page, which names it. */
  name: string;
  /** Most connected first. */
  pages: string[];
  /** Pairs of its pages that link to each other. */
  links: number;
  /** Regions tied to this one by links, strongest first. */
  ties: { region: number; links: number }[];
}

export interface Cell {
  page: string;
  region: number;
  center: Point;
  /** Diameter of the circle around the centre that stays inside the cell. */
  room: number;
  /** In order around the cell; `across` is the page on the other side, or null for the sea. */
  sides: { points: Point[]; across: string | null }[];
}

/** A cell as the Voronoi diagram gives it: corners, and the page across the side from each to the next. */
interface RawCell extends Omit<Cell, 'sides'> {
  ring: Point[];
  across: (string | null)[];
}

export interface RegionMap {
  regions: Region[];
  cells: Map<string, Cell>;
  /** minX, minY, maxX, maxY of the land. */
  bounds: [number, number, number, number];
}

/** Groups below this size join the group they are most tied to. */
const MIN_REGION = 4;
/** Pages this close to the strongest of their region are level with it: the whole vault decides between them. */
const LEVEL = 0.95;
/** Distance between neighbouring pages, in map units. */
const STEP = 40;

/** The map shows what the vault knows today: archived pages, old rollups and indexes stay off it. */
function onMap(derived: Derived, id: string): boolean {
  const page = derived.pageById.get(id);
  return page !== undefined && page.indexed && page.kind !== 'nav' && page.kind !== 'fold';
}

const isDated = (id: string): boolean => /^\d{4}-\d{2}-\d{2}/.test(shortLabel(id));

/** The page groups, largest first, each with its most connected pages first; a page without links to any of them is in none. */
export function groupPages(graph: VaultGraph, derived: Derived): string[][] {
  const g = new Graph<Record<string, never>, { weight: number }>({ type: 'undirected' });
  // Sorted, and with a seeded generator: the same links always give the same regions.
  for (const id of graph.nodes().sort()) if (onMap(derived, id)) g.addNode(id);
  for (const key of graph.edges().sort()) {
    const [a, b] = graph.extremities(key);
    if (g.hasNode(a) && g.hasNode(b)) g.addEdge(a, b, { weight: graph.getEdgeAttribute(key, 'weight') });
  }
  for (const id of g.nodes()) if (g.degree(id) === 0) g.dropNode(id);
  if (g.order === 0) return [];
  let draw = 0;
  const communities = louvain(g, { getEdgeWeight: 'weight', resolution: 1.2, rng: () => hash01(`louvain${draw++}`) });

  const groups = new Map<number, Set<string>>();
  for (const [id, c] of Object.entries(communities)) groups.set(c, (groups.get(c) ?? new Set()).add(id));
  for (;;) {
    const small = [...groups].filter(([, m]) => m.size < MIN_REGION).sort((a, b) => a[1].size - b[1].size || a[0] - b[0]);
    let merged = false;
    for (const [c, members] of small) {
      const ties = new Map<number, number>();
      for (const id of members)
        g.forEachEdge(id, (_e, attrs, s, t) => {
          const other = [...groups].find(([, m]) => m.has(s === id ? t : s))?.[0];
          if (other !== undefined && other !== c) ties.set(other, (ties.get(other) ?? 0) + attrs.weight);
        });
      const target = [...ties].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
      if (target === undefined) continue; // an island of its own
      for (const id of members) groups.get(target)?.add(id);
      groups.delete(c);
      merged = true;
      break;
    }
    if (!merged) break;
  }

  const everyone = new Set(g.nodes());
  const degreeIn = (id: string, members: Set<string>): number => {
    let sum = 0;
    g.forEachEdge(id, (_e, attrs, s, t) => {
      if (members.has(s === id ? t : s)) sum += attrs.weight;
    });
    return sum;
  };
  return [...groups.values()]
    .map((members) => {
      const strength = new Map([...members].map((id) => [id, degreeIn(id, members)]));
      const pages = [...members].sort((a, b) => (strength.get(b) ?? 0) - (strength.get(a) ?? 0) || a.localeCompare(b));
      // The first lasting page names the region. Between level ones a hair decides, and the name
      // could be the lesser-known page's: the one with more links in the whole vault goes first.
      const first = pages.indexOf(hubOf(pages));
      const level = pages
        .slice(first)
        .filter((id) => !isDated(id) && (strength.get(id) ?? 0) >= LEVEL * (strength.get(pages[first] ?? '') ?? 0));
      const lead = level.reduce((best, id) => (degreeIn(id, everyone) > degreeIn(best, everyone) ? id : best), pages[first] ?? '');
      return [...pages.slice(0, first), lead, ...pages.slice(first).filter((id) => id !== lead)];
    })
    .sort((a, b) => b.length - a.length || (a[0] ?? '').localeCompare(b[0] ?? ''));
}

/** A region is called after its most connected page, a lasting one rather than a dated report. */
export function hubOf(pages: string[]): string {
  return pages.find((id) => !isDated(id)) ?? pages[0] ?? '';
}

/** The pages that say what a region is about: its most connected ones, dated reports last. */
export function representatives(region: Region, count: number): string[] {
  return [...region.pages].sort((a, b) => Number(isDated(a)) - Number(isDated(b))).slice(0, count);
}

interface Disc extends SimulationNodeDatum {
  r: number;
}

/** Discs of the regions' sizes, touching, the tied ones close to each other. */
function placeRegions(sizes: number[], ties: { source: number; target: number; links: number }[]): Point[] {
  const discs: Disc[] = sizes.map((n, i) => {
    // The sunflower below puts page n at STEP * 0.56 * sqrt(n), so that is where a region ends.
    const angle = i * 2.4;
    return { r: STEP * 0.56 * Math.sqrt(n) + STEP * 0.42, x: 60 * Math.sqrt(i) * Math.cos(angle), y: 60 * Math.sqrt(i) * Math.sin(angle) };
  });
  const most = Math.max(1, ...ties.map((t) => t.links));
  const simulation = forceSimulation(discs)
    .force(
      'ties',
      forceLink<Disc, { source: number; target: number; links: number }>(ties)
        .distance((l) => (l.source as unknown as Disc).r + (l.target as unknown as Disc).r)
        .strength((l) => 0.5 * Math.sqrt(l.links / most)),
    )
    .force('charge', forceManyBody().strength(-20))
    // Wider than tall, like the window.
    .force('x', forceX(0).strength(0.05))
    .force('y', forceY(0).strength(0.09))
    .force('collide', forceCollide<Disc>((d) => d.r).iterations(6))
    .stop();
  simulation.tick(400);
  return discs.map((d) => [d.x ?? 0, d.y ?? 0]);
}

/** Sunflower order: the hub in the middle, the others around it, all with the same room. */
function sunflower(center: Point, pages: string[]): Point[] {
  const turn = 2 * Math.PI * hash01(pages[0] ?? '');
  return pages.map((_id, i) => {
    const r = i === 0 ? 0 : STEP * 0.56 * Math.sqrt(i + 0.35);
    const a = turn + i * Math.PI * (3 - Math.sqrt(5));
    return [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)];
  });
}

/** Points of open water around the land, so that the outer cells end in a coast. */
function sea(land: Point[], [minX, minY, maxX, maxY]: [number, number, number, number]): Point[] {
  const nearest = Delaunay.from(land);
  const points: Point[] = [];
  const gap = STEP * 0.55;
  for (let x = minX - 4 * STEP; x <= maxX + 4 * STEP; x += gap)
    for (let y = minY - 4 * STEP; y <= maxY + 4 * STEP; y += gap) {
      // Off the grid by a seeded amount, or the coast shows the grid.
      const p: Point = [x + gap * 0.7 * (hash01(`x${x},${y}`) - 0.5), y + gap * 0.7 * (hash01(`y${x},${y}`) - 0.5)];
      const l = land[nearest.find(p[0], p[1])];
      if (l && Math.hypot(l[0] - p[0], l[1] - p[1]) > STEP * 1.05) points.push(p);
    }
  return points;
}

function boundsOf(points: Iterable<Point>): [number, number, number, number] {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

function centroid(ring: Point[]): Point {
  let [area, cx, cy] = [0, 0, 0];
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i] as Point;
    const [bx, by] = ring[(i + 1) % ring.length] as Point;
    const cross = ax * by - bx * ay;
    area += cross;
    cx += (ax + bx) * cross;
    cy += (ay + by) * cross;
  }
  return area === 0 ? (ring[0] ?? [0, 0]) : [cx / (3 * area), cy / (3 * area)];
}

/** Twice the distance from the centre to the nearest side. */
function roomIn(ring: Point[], [cx, cy]: Point): number {
  const distances = ring.map(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length] as Point;
    const length = Math.hypot(bx - ax, by - ay);
    return length === 0 ? Infinity : Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / length;
  });
  return 2 * Math.min(...distances);
}

export function buildRegionMap(graph: VaultGraph, derived: Derived): RegionMap {
  const groups = groupPages(graph, derived);
  const regionOf = new Map(groups.flatMap((pages, i) => pages.map((id) => [id, i] as const)));
  const links = new Map<string, { source: number; target: number; links: number }>();
  const inside = groups.map(() => 0);
  graph.forEachEdge((_key, _attrs, s, t) => {
    const a = regionOf.get(s);
    const b = regionOf.get(t);
    if (a === undefined || b === undefined) return;
    if (a === b) {
      inside[a] = (inside[a] ?? 0) + 1;
      return;
    }
    const [source, target] = a < b ? [a, b] : [b, a];
    const key = `${source},${target}`;
    const tie = links.get(key) ?? { source, target, links: 0 };
    tie.links++;
    links.set(key, tie);
  });
  const ties = [...links.values()].sort((a, b) => b.links - a.links || a.source - b.source || a.target - b.target);
  if (groups.length === 0) return { regions: [], cells: new Map(), bounds: [0, 0, 1, 1] };

  const centers = placeRegions(
    groups.map((p) => p.length),
    ties.map((t) => ({ ...t })), // d3 replaces the ends with the discs
  );
  const ids = groups.flat();
  let points = groups.flatMap((pages, i) => sunflower(centers[i] ?? [0, 0], pages));
  const water = sea(points, boundsOf(points));
  const box = boundsOf([...points, ...water]);
  const voronoiOf = (land: Point[]) =>
    Delaunay.from([...land, ...water]).voronoi([box[0] - STEP, box[1] - STEP, box[2] + STEP, box[3] + STEP]);
  // Two rounds towards the middle of each cell even out the seams between the discs.
  for (let round = 0; round < 2; round++) {
    const voronoi = voronoiOf(points);
    points = points.map((p, i) => {
      const ring = voronoi.cellPolygon(i) as Point[] | null;
      return ring ? centroid(ring.slice(0, -1)) : p;
    });
  }

  const voronoi = voronoiOf(points);
  const raw = ids.map((page, i): RawCell => {
    const ring = ((voronoi.cellPolygon(i) as Point[] | null) ?? []).slice(0, -1);
    const neighbors = [...voronoi.neighbors(i)];
    const across = ring.map((a, k) => {
      const b = ring[(k + 1) % ring.length] as Point;
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const distance = (j: number): number => {
        const [x, y] = points[j] ?? water[j - points.length] ?? [Infinity, Infinity];
        return Math.hypot(x - mid[0], y - mid[1]);
      };
      const j = neighbors.reduce((best, n) => (distance(n) < distance(best) ? n : best), neighbors[0] ?? -1);
      return ids[j] ?? null;
    });
    const center = points[i] ?? [0, 0];
    return { page, region: regionOf.get(page) ?? 0, center, room: roomIn(ring, center), ring, across };
  });
  const cells = new Map(roundBorders(raw).map((c) => [c.page, c]));

  const regions = groups.map((pages, id): Region => {
    return {
      id,
      name: shortLabel(hubOf(pages)),
      pages,
      links: inside[id] ?? 0,
      ties: ties
        .filter((t) => t.source === id || t.target === id)
        .map((t) => ({ region: t.source === id ? t.target : t.source, links: t.links })),
    };
  });
  return { regions, cells, bounds: boundsOf([...cells.values()].flatMap(outlineOf)) };
}

const at = ([x, y]: Point): string => `${x.toFixed(3)},${y.toFixed(3)}`;
const sideKey = (a: Point, b: Point): string => [at(a), at(b)].sort().join(' ');
const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * Rounds the borders of the regions, in the cells themselves: the cells on the two sides of a
 * border keep the same line, and none shows past it. Where three areas meet the corner stays.
 */
function roundBorders(raw: RawCell[]): Cell[] {
  const regionOf = new Map(raw.map((c) => [c.page, c.region]));
  const ends = new Map<string, Map<string, Point>>(); // corner → the corners after it along a border
  const border = new Set<string>();
  for (const cell of raw)
    cell.ring.forEach((a, i) => {
      const other = cell.across[i];
      if (other && regionOf.get(other) === cell.region) return;
      const b = cell.ring[(i + 1) % cell.ring.length] as Point;
      if (at(a) === at(b)) return;
      border.add(sideKey(a, b));
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const)
        ends.set(at(from), (ends.get(at(from)) ?? new Map<string, Point>()).set(at(to), to));
    });

  // The curve that touches every side of the border in its middle, with the corners as controls.
  const curve = (corner: Point, t: number): Point => {
    const next = [...(ends.get(at(corner))?.values() ?? [])].sort((p, q) => at(p).localeCompare(at(q)));
    const [p, q] = next;
    if (next.length !== 2 || !p || !q) return corner;
    const [from, to] = [between(corner, p, 0.5), between(corner, q, 0.5)];
    return between(between(from, corner, t), between(corner, to, t), t);
  };
  const half = (corner: Point, towards: Point): Point[] => {
    const first = [...(ends.get(at(corner))?.values() ?? [])].sort((p, q) => at(p).localeCompare(at(q)))[0];
    const back = first !== undefined && at(first) === at(towards);
    return [0.5, 0.65, 0.8].map((t) => curve(corner, back ? 1 - t : t)); // from the corner to the middle of the side
  };
  return raw.map(({ ring, across, ...cell }) => ({
    ...cell,
    sides: ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length] as Point;
      const points = border.has(sideKey(a, b))
        ? [...half(a, b), between(a, b, 0.5), ...half(b, a).reverse()]
        : [curve(a, 0.5), curve(b, 0.5)];
      return { points, across: across[i] ?? null };
    }),
  }));
}

/** The closed line around a cell. */
export const outlineOf = (cell: Cell): Point[] => cell.sides.flatMap((s) => s.points);

/**
 * The lines between areas. `area` says which area a page belongs to now (null: not drawn, open
 * water), so the same map gives the borders of the regions and the coast of the pages shown.
 */
export function borders(map: RegionMap, area: (page: string) => number | null): Point[][] {
  return [...map.cells.values()].flatMap((cell) => {
    const own = area(cell.page);
    if (own === null) return [];
    return cell.sides.flatMap(({ points, across }) => {
      const other = across === null ? null : area(across);
      // A line between two regions belongs to one of them, or it would be drawn twice.
      return other === own || (other !== null && other < own) ? [] : [points];
    });
  });
}

/** Which names fit on screen without covering one another, the first ones served first. */
export function placeNames(names: { x: number; y: number; text: string }[]): boolean[] {
  const taken: { x: number; y: number; half: number }[] = [];
  return names.map(({ x, y, text }) => {
    const half = 3.6 * text.length + 4; // about the width of 12 px text
    if (taken.some((t) => Math.abs(t.x - x) < t.half + half && Math.abs(t.y - y) < 18)) return false;
    taken.push({ x, y, half });
    return true;
  });
}

/** The middle of some pages of the map. */
export function centerOf(map: RegionMap, pages: string[]): Point {
  const centers = pages.flatMap((id) => map.cells.get(id) ?? []).map((c) => c.center);
  const n = Math.max(1, centers.length);
  return [centers.reduce((sum, c) => sum + c[0], 0) / n, centers.reduce((sum, c) => sum + c[1], 0) / n];
}

/** Whether a page's name fits in a cell, broken at its hyphens and never inside a word. */
export function nameFits(name: string, room: number): boolean {
  let lines = 1;
  let used = 0;
  for (const word of name.split(/(?<=-)/)) {
    const width = 6.9 * word.length; // 12 px semibold
    if (width > room) return false;
    if (used + width > room) {
      lines++;
      used = 0;
    }
    used += width;
  }
  return 15 * lines <= room;
}
