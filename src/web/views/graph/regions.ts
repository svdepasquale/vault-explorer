import {
  Delaunay,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  polygonArea,
  type SimulationNodeDatum,
} from 'd3';
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import type { Derived } from '../../app/derived.ts';
import { shortLabel } from '../../app/format.ts';
import { onMap } from '../../app/map-pages.ts';
import { hash01, type VaultGraph } from './build.ts';

// The map view's geometry: the vault's pages grouped by their links, each group a region, each
// page a cell of it. The idea is the atlas of cattanisimone/memini; the method is GMap's
// (Gansner, Hu, Kobourov 2010): place the groups, place the pages, and let the Voronoi cells of
// the pages, merged by group, draw the borders. All of it is a function of the links and of where
// the pages were before (map-memory.ts keeps that): filters, colors and the replay only choose how
// the cells are drawn.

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
  ties: Tie[];
}

export interface Tie {
  region: number;
  /** Pairs of pages that link the two regions. */
  links: number;
  /** The same for the regions' sizes, 1 for the strongest tie of the map: large regions are not close just for being large. */
  strength: number;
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
  bounds: Bounds;
  /** Where each page's cell was drawn from: given back to `buildRegionMap`, it draws the same map again. */
  places: Places;
}

export type Bounds = [number, number, number, number];
export type Places = ReadonlyMap<string, Point>;

/** Groups below this size join the group they are most tied to. */
const MIN_REGION = 4;
/** Pages this close to the strongest of their region are level with it: the whole vault decides between them. */
const LEVEL = 0.95;
/** Distance between neighbouring pages, in map units. */
const STEP = 40;

/** What the map is drawn from, as one text: the same one gives the same map, whatever else changed in the vault. */
export function linksKey(graph: VaultGraph, derived: Derived): string {
  const pairs = graph.mapEdges((_key, attrs, a, b) => ({ ends: a < b ? [a, b] : [b, a], weight: attrs.weight }));
  return pairs
    .filter(({ ends }) => ends.every((id) => onMap(derived, id)))
    .map(({ ends, weight }) => `${ends.join('\t')}\t${weight.toFixed(3)}`)
    .sort()
    .join('\n');
}

export const isDated = (id: string): boolean => /^\d{4}-\d{2}-\d{2}/.test(shortLabel(id));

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

interface Disc extends SimulationNodeDatum {
  index?: number;
  r: number;
}

interface TieEnds {
  source: number;
  target: number;
  links: number;
  strength: number;
}

/** Below this strength of its best tie, a region stands off the others, the more the weaker it is. */
const LOOSE = 0.35;
/** Ties at least this strong should be seen as a shared border. */
const STRONG = 0.4;
/** Layouts tried for a map drawn from nothing; the best one is kept. */
const STARTS = 120;
/** Regions placed over all the tries: with many of them there are fewer tries, or drawing the map takes seconds. */
const PLACED = 1000;
const ORIGIN: Point = [0, 0];

/** The sunflower below puts page n at STEP * 0.56 * sqrt(n), so that is where a region ends. */
const reach = (pages: number): number => STEP * 0.56 * Math.sqrt(pages);
const radius = (pages: number): number => reach(pages) + STEP * 0.42;

/** The regions as discs that pull on the ones they are tied to, without overlapping; `moat` is the widest water around a loose one, in steps. */
function regionForces(discs: Disc[], ties: TieEnds[], moat: number) {
  const best = discs.map((_d, i) => Math.max(0, ...ties.filter((t) => t.source === i || t.target === i).map((t) => t.strength)));
  const water = best.map((b) => STEP * moat * Math.max(0, 1 - b / LOOSE));
  return (
    forceSimulation(discs)
      .force(
        'ties',
        // d3 replaces the ends with the discs, in a copy.
        forceLink<Disc, TieEnds>(ties.map((t) => ({ ...t })))
          .distance((t) => (t.source as unknown as Disc).r + (t.target as unknown as Disc).r)
          .strength((t) => 0.6 * t.strength),
      )
      .force('charge', forceManyBody().strength(-5))
      // Wider than tall, like the window.
      .force('x', forceX(0).strength(0.05))
      .force('y', forceY(0).strength(0.08))
      .force('collide', forceCollide<Disc>((d) => d.r + (water[d.index ?? 0] ?? 0)).iterations(6))
      .stop()
  );
}

const placeOf = (d: Disc): Point => [d.x ?? 0, d.y ?? 0];

/** Where the regions go on a map drawn from nothing: of several layouts, the compact one that leaves the fewest strong ties apart. */
function placeRegions(sizes: number[], ties: TieEnds[]): Point[] {
  const radii = sizes.map(radius);
  let kept: Point[] = [];
  let lowest = Infinity;
  const starts = Math.max(6, Math.min(STARTS, Math.round(PLACED / sizes.length)));
  for (let start = 0; start < starts; start++) {
    const discs = radii.map((r, i): Disc => {
      const angle = 2 * Math.PI * hash01(`a${start},${i}`);
      const distance = 60 * Math.sqrt(i) * (0.5 + hash01(`d${start},${i}`));
      return { r, x: distance * Math.cos(angle), y: distance * Math.sin(angle) };
    });
    regionForces(discs, ties, 0.9).tick(150);
    let cost = 0;
    for (const t of ties) {
      const [a, b] = [discs[t.source], discs[t.target]];
      if (!a || !b) continue;
      const gap = Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0)) - a.r - b.r;
      if (gap > STEP * 0.3) cost += t.strength ** 2 * (6 + gap / STEP);
    }
    const [minX, minY, maxX, maxY] = boundsOf(
      discs.flatMap((d): Point[] => [
        [(d.x ?? 0) - d.r, (d.y ?? 0) - d.r],
        [(d.x ?? 0) + d.r, (d.y ?? 0) + d.r],
      ]),
    );
    cost += Math.max((maxX - minX) / 1.4, maxY - minY) / STEP;
    if (cost < lowest) {
      lowest = cost;
      kept = discs.map(placeOf);
    }
  }
  return kept;
}

const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/**
 * The map after an update: every region pulled back to where most of its pages were, by the same
 * forces that place it on a new map, and every page to its old spot in the region.
 */
function moveOn(groups: string[][], ties: TieEnds[], places: Places): Point[] {
  const sizes = groups.map((pages) => pages.length);
  let fresh: Point[] | null = null;
  const before = groups.map((pages, i): Point => {
    const known = pages.flatMap((id) => [places.get(id) ?? []].filter((p): p is Point => p.length === 2));
    if (known.length > 0) return [middle(known.map((p) => p[0])), middle(known.map((p) => p[1]))];
    fresh ??= placeRegions(sizes, ties);
    return fresh[i] ?? ORIGIN;
  });
  const discs = before.map(([x, y], i): Disc => ({ x, y, r: radius(sizes[i] ?? 0) }));
  regionForces(discs, ties, 1.2)
    .force('back-x', forceX<Disc>((_d, i) => before[i]?.[0] ?? 0).strength(0.225))
    .force('back-y', forceY<Disc>((_d, i) => before[i]?.[1] ?? 0).strength(0.225))
    .tick(200);

  const spots = groups.flatMap((pages, i) =>
    pages.map((id): Point => {
      const [x, y] = placeOf(discs[i] ?? { r: 0 });
      const old = places.get(id);
      const limit = reach(pages.length);
      if (!old) {
        const angle = 2 * Math.PI * hash01(id);
        return [x + limit * Math.cos(angle), y + limit * Math.sin(angle)];
      }
      const [dx, dy] = [old[0] - (before[i]?.[0] ?? 0), old[1] - (before[i]?.[1] ?? 0)];
      const k = Math.min(1, limit / Math.max(1e-9, Math.hypot(dx, dy)));
      return [x + dx * k, y + dy * k];
    }),
  );
  const pages = spots.map(([x, y]): SimulationNodeDatum => ({ x, y }));
  forceSimulation(pages)
    .force('x', forceX((_d, i) => spots[i]?.[0] ?? 0).strength(0.1))
    .force('y', forceY((_d, i) => spots[i]?.[1] ?? 0).strength(0.1))
    .force('collide', forceCollide(STEP * 0.48).iterations(4))
    .stop()
    .tick(150);
  return pages.map((d) => [d.x ?? 0, d.y ?? 0]);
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
function sea(land: Point[]): Point[] {
  const [minX, minY, maxX, maxY] = boundsOf(land);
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

function boundsOf(points: Iterable<Point>): Bounds {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

const voronoiOf = (land: Point[], water: Point[]) => {
  const box = boundsOf([...land, ...water]);
  return Delaunay.from([...land, ...water]).voronoi([box[0] - STEP, box[1] - STEP, box[2] + STEP, box[3] + STEP]);
};

/** The sea without its puddles: water closed in by land and smaller than a page's cell is no lake, only a gap between cells. */
function withoutPuddles(land: Point[], water: Point[]): Point[] {
  const voronoi = voronoiOf(land, water);
  const areaOf = (i: number): number => Math.abs(polygonArea((voronoi.cellPolygon(i) as Point[] | null) ?? []));
  const cell = land.reduce((sum, _p, i) => sum + areaOf(i), 0) / Math.max(1, land.length);
  const seen = new Set<number>();
  const dry = new Set<number>();
  for (let start = land.length; start < land.length + water.length; start++) {
    if (seen.has(start)) continue;
    const body = [start];
    seen.add(start);
    for (const i of body)
      for (const next of voronoi.neighbors(i))
        if (next >= land.length && !seen.has(next)) {
          seen.add(next);
          body.push(next);
        }
    if (body.reduce((sum, i) => sum + areaOf(i), 0) < cell) for (const i of body) dry.add(i);
  }
  return water.filter((_p, i) => !dry.has(land.length + i));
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

/**
 * The map of the vault. With the places of an earlier map the pages stay about where they were;
 * with `exact`, for the same links, exactly there.
 */
export function buildRegionMap(graph: VaultGraph, derived: Derived, places?: Places, exact = false): RegionMap {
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
  if (groups.length === 0) return { regions: [], cells: new Map(), bounds: [0, 0, 1, 1], places: new Map() };

  const share = (t: { source: number; target: number; links: number }): number =>
    t.links / Math.sqrt((groups[t.source]?.length ?? 1) * (groups[t.target]?.length ?? 1));
  const top = Math.max(...[...links.values()].map(share));
  const ties = [...links.values()]
    .map((t): TieEnds => ({ ...t, strength: share(t) / top }))
    .sort((a, b) => b.links - a.links || a.source - b.source || a.target - b.target);

  const ids = groups.flat();
  const kept = places ? ids.flatMap((id) => [places.get(id)].filter((p) => p !== undefined)) : [];
  let points: Point[];
  if (exact && kept.length === ids.length) points = kept;
  else {
    if (places && kept.length > 0) points = moveOn(groups, ties, places);
    else {
      const centers = placeRegions(
        groups.map((p) => p.length),
        ties,
      );
      points = groups.flatMap((pages, i) => sunflower(centers[i] ?? ORIGIN, pages));
    }
    // Two rounds towards the middle of each cell even out the seams between the discs.
    const water = sea(points);
    for (let round = 0; round < 2; round++) {
      const voronoi = voronoiOf(points, water);
      points = points.map((p, i) => {
        const ring = voronoi.cellPolygon(i) as Point[] | null;
        return ring ? centroid(ring.slice(0, -1)) : p;
      });
    }
  }

  // From the final points only, so that the same places always give the same coast.
  const water = withoutPuddles(points, sea(points));
  const voronoi = voronoiOf(points, water);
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
        .map((t) => ({ region: t.source === id ? t.target : t.source, links: t.links, strength: t.strength }))
        .sort((a, b) => b.strength - a.strength),
    };
  });
  return {
    regions,
    cells,
    bounds: boundsOf([...cells.values()].flatMap(outlineOf)),
    places: new Map(ids.map((id, i) => [id, points[i] ?? ORIGIN])),
  };
}

/** Whether most of the strong ties are seen as a shared border; null on a map with too few of them to tell. */
export function tiesMeet(map: RegionMap): boolean | null {
  const touching = new Set<string>();
  for (const cell of map.cells.values())
    for (const { across } of cell.sides) {
      const other = across === null ? undefined : map.cells.get(across)?.region;
      if (other !== undefined && other !== cell.region) touching.add(`${cell.region},${other}`);
    }
  const strong = map.regions.flatMap((r) =>
    r.ties.filter((t) => t.region > r.id && t.strength >= STRONG).map((t) => touching.has(`${r.id},${t.region}`)),
  );
  return strong.length < 4 ? null : strong.filter(Boolean).length >= 0.6 * strong.length;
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
 * The lines between areas, each drawn once: the coast, and the borders between regions. `drawn`
 * leaves pages out (not born yet in a replay): what is next to them is coast.
 */
export function borders(map: RegionMap, drawn: (page: string) => boolean = () => true): { coast: Point[][]; inland: Point[][] } {
  const coast: Point[][] = [];
  const inland: Point[][] = [];
  for (const cell of map.cells.values()) {
    if (!drawn(cell.page)) continue;
    for (const { points, across } of cell.sides) {
      const other = across !== null && drawn(across) ? map.cells.get(across)?.region : undefined;
      if (other === undefined) coast.push(points);
      else if (other > cell.region) inland.push(points);
    }
  }
  return { coast, inland };
}
