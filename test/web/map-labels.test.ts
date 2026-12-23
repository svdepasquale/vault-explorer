import { zoomIdentity } from 'd3';
import { describe, expect, it } from 'vitest';
import type { Link, Page } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { PALETTES } from '../../src/web/app/palette.ts';
import { DEFAULT_GRAPH } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { type Box, clip, grown, overlaps, tooClose } from '../../src/web/views/graph/labels.ts';
import { type LabelInput, type MapLabels, mapLabels } from '../../src/web/views/graph/map-labels.ts';
import { bookmarkBox, bookmarkSmall, type MapContext, RING } from '../../src/web/views/graph/map-look.ts';
import { buildRegionMap, hubOf } from '../../src/web/views/graph/regions.ts';
import { link, webModel, webPage } from './model.ts';

// Four regions of long names, every page with a ring and a bookmark: the worst case for the names.
const names = ['garden-tool-shed', 'kitchen', 'attic-window', 'cellar'];
const day = (n: number): string => `2026-03-${String(n).padStart(2, '0')}T10:00:00Z`;
const pages: Page[] = [];
const links: Link[] = [];
for (const [r, name] of names.entries()) {
  const ids = Array.from({ length: 9 - r }, (_v, i) => `entities/${name}${i ? `-number-${i}` : ''}`);
  // The hub of each region is its youngest page.
  for (const [i, id] of ids.entries()) pages.push(webPage(id, { git: { first: day(i === 0 ? 20 : i), last: null, commits: [] } }));
  for (const [i, id] of ids.entries()) for (const other of ids.slice(i + 1, i ? i + 3 : undefined)) links.push(link(id, other, null));
}
const derived = derive(webModel({ pages, links }));
const graph = buildGraph(derived);
const map = buildRegionMap(graph, derived);
const everyone = new Set(map.cells.keys());

function written(k: number, over: Partial<LabelInput> = {}, ctx: Partial<MapContext> = {}): MapLabels {
  const view = zoomIdentity.translate(500, 350).scale(k);
  return mapLabels({
    map,
    ctx: {
      derived,
      settings: DEFAULT_GRAPH,
      selected: null,
      highlight: null,
      palette: PALETTES.light,
      usage: null,
      time: null,
      visible: everyone,
      shown: everyone,
      reach: null,
      changed: new Set(),
      threads: new Map(),
      ...ctx,
    },
    view: { k, apply: (p) => view.apply(p) },
    level: k < 1.6 ? 'vault' : 'region',
    frame: { x: 8, y: 8, w: 984, h: 684 },
    cards: [{ x: 12, y: 12, w: 248, h: 250 }],
    compact: false,
    measure: (text) => 7 * text.length,
    hovered: null,
    dwelled: null,
    previewFrame: { x: 12, y: 52, w: 976, h: 636 },
    selected: null,
    neighbors: [],
    framed: null,
    regions: null,
    strengthOf: () => 1,
    marksOf: () => ({ ring: true, bookmark: true }),
    ...over,
  });
}

/** What a page has at its dot, as drawn. */
function marks({ dots }: MapLabels, k: number, visible: ReadonlySet<string> = everyone): { page: string; box: Box }[] {
  return [...dots]
    .filter(([page]) => visible.has(page))
    .flatMap(([page, { at, r }]) => {
      const edge = r + RING;
      const mark = bookmarkBox(r, bookmarkSmall((map.cells.get(page)?.room ?? 0) * k));
      return [
        { page, box: { x: at[0] - edge, y: at[1] - edge, w: 2 * edge, h: 2 * edge } },
        { page, box: grown({ ...mark, x: at[0] + mark.x, y: at[1] + mark.y }, 0.5) },
      ];
    });
}
const texts = ({ names: pagesNamed, titles }: MapLabels, selected: string | null = null) => [
  ...pagesNamed.map(({ page, layout, box, leader }) => ({
    of: page,
    // The open page stands on a plate, drawn around the middle of its box (app.css).
    box:
      page === selected
        ? { x: box.x + box.w / 2 - layout.w / 2 - 7, y: box.y + box.h / 2 - layout.h / 2 - 4, w: layout.w + 14, h: layout.h + 8 }
        : box,
    halo: page === selected ? 0 : 2,
    leader,
  })),
  ...titles.map(({ region, box, leader }) => ({ of: hubOf(region.pages), box, halo: 2.5, leader })),
];
/** Every text over a mark, its own included, and every line that passes by the dot of another page. */
function covered(labels: MapLabels, k: number, selected: string | null = null, visible?: ReadonlySet<string>): string[] {
  const drawn = marks(labels, k, visible);
  return texts(labels, selected).flatMap(({ of, box, halo, leader }) => [
    ...drawn.filter((m) => overlaps(grown(box, halo - 0.01), m.box)).map((m) => `${of} over ${m.page}`),
    ...drawn.filter((m) => m.page !== of && leader && tooClose(leader, m.box)).map((m) => `line of ${of} by ${m.page}`),
  ]);
}

describe('what is written on the map', () => {
  it.each([0.8, 1, 1.4, 1.8, 2.6])('covers no dot, ring or bookmark, at scale %s', (k) => {
    const labels = written(k);
    expect(texts(labels).length).toBeGreaterThan(0);
    expect(covered(labels, k)).toEqual([]);
  });

  it('covers none around any page that is open or under the pointer', () => {
    for (const k of [0.8, 1.2, 1.8])
      for (const id of everyone) {
        const neighbors = [...everyone].filter((other) => other !== id);
        expect(covered(written(k, { selected: id, neighbors }, { selected: id }), k, id)).toEqual([]);
        expect(covered(written(k, { hovered: id }), k)).toEqual([]);
      }
  });

  it('covers none on any day of a replay', () => {
    for (let d = 1; d < 30; d++) {
      const time = Date.parse(day(d));
      const shown = new Set([...everyone].filter((id) => (derived.bornAt(derived.pageById.get(id) as Page) ?? 0) <= time));
      expect(covered(written(1, {}, { time, shown, visible: shown }), 1, null, shown)).toEqual([]);
    }
  });

  it('keeps out of the cards what a name moves: the dots aside, and its line', () => {
    const card = { x: 12, y: 12, w: 248, h: 360 };
    const wrong: string[] = [];
    for (const k of [0.6, 0.9])
      for (const id of [...everyone].slice(0, 12))
        for (const [x, y] of [
          [267, 350],
          [267, 370],
          [225, 385],
          [282, 345],
        ] as const) {
          // The page that is open stands at a side of the card.
          const [cx, cy] = map.cells.get(id)?.center ?? [0, 0];
          const view = zoomIdentity.translate(x - k * cx, y - k * cy).scale(k);
          const over = { selected: id, cards: [card], view: { k, apply: (p: [number, number]) => view.apply(p) } };
          const labels = written(k, over, { selected: id });
          for (const { page, box } of marks(labels, k)) {
            const [hx, hy] = view.apply(map.cells.get(page)?.center ?? [0, 0]);
            const [dx, dy] = labels.dots.get(page)?.at ?? [0, 0];
            if (Math.hypot(dx - hx, dy - hy) > 0.01 && !labels.names.some((n) => n.page === page && n.inside) && overlaps(box, card))
              wrong.push(`${page} under the card`);
          }
          for (const { of, leader } of texts(labels))
            if (leader && clip(leader, card).length > 0) wrong.push(`line of ${of} under the card`);
        }
    expect(wrong).toEqual([]);
  });

  it('leaves the page under the pointer in sight, on a map too crowded for the names of its regions', () => {
    for (const id of everyone) {
      const labels = written(0.12, { hovered: id }, {});
      const mine = marks(labels, 0.12).filter((m) => m.page === id);
      expect(labels.titles.filter((t) => hubOf(t.region.pages) !== id && mine.some((m) => overlaps(t.box, m.box)))).toEqual([]);
    }
  });

  it('puts the plate of the open page clear of its own dot, also inside its cell', () => {
    const inside = [...everyone].flatMap((id) =>
      written(4, { selected: id }, { selected: id }).names.filter((n) => n.page === id && n.inside),
    );
    expect(inside.length).toBeGreaterThan(0);
    for (const { page } of inside) expect(covered(written(4, { selected: page }, { selected: page }), 4, page)).toEqual([]);
  });

  it('joins the name of the open page to its dot when it had to go further', () => {
    const far = [...everyone].flatMap((id) => written(0.6, { selected: id }, { selected: id }).names.filter((n) => n.leader !== null));
    expect(far.length).toBeGreaterThan(0);
  });

  it('keeps its texts four pixels apart', () => {
    const boxes = texts(written(1, { selected: 'entities/kitchen', neighbors: [...everyone].slice(0, 20) })).map((t) => t.box);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(overlaps(a, b, 4)).toBe(false);
  });

  it('names at most eight neighbours, and no page twice', () => {
    const labels = written(1, { selected: 'entities/kitchen', neighbors: [...everyone].filter((id) => id !== 'entities/kitchen') });
    const all = texts(labels).map((t) => t.of);
    expect(labels.names.length).toBeLessThanOrEqual(9);
    expect(new Set(all).size).toBe(all.length);
  });

  it('goes around the preview, which stays twelve pixels off its cell and the name of the page', () => {
    const id = 'entities/garden-tool-shed';
    const labels = written(1, { hovered: id, dwelled: id });
    const preview = labels.preview?.box as Box;
    const own = labels.names.find((n) => n.page === id)?.box as Box;
    expect(overlaps(preview, own, 11.9)).toBe(false);
    for (const { box } of texts(labels)) expect(overlaps(grown(preview, 3.9), box)).toBe(false);
  });

  it('names a region at its hub or not at all: in a replay only once that page is there', () => {
    const at = (when: string) => {
      const time = Date.parse(when);
      const shown = new Set([...everyone].filter((id) => (derived.bornAt(derived.pageById.get(id) as Page) ?? 0) <= time));
      return written(1, { marksOf: () => ({ ring: false, bookmark: false }) }, { time, shown, visible: shown });
    };
    expect(at(day(12)).titles).toEqual([]);
    // Born in the last days, the hubs carry their own names; then the regions do.
    expect(
      at(day(21))
        .names.map((n) => n.page)
        .sort(),
    ).toContain('entities/kitchen');
    expect(
      at('2026-04-20T10:00:00Z')
        .titles.map((t) => t.region.name)
        .sort(),
    ).toEqual([...names].sort());
  });
});
