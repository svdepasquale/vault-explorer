import { polygonArea, polygonContains } from 'd3';
import { describe, expect, it } from 'vitest';
import type { Link, Page } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { hasCell } from '../../src/web/app/map-pages.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { recallMap, redrawMap, mapOf as remembered, undoRedraw } from '../../src/web/views/graph/map-memory.ts';
import { pairWording, regionLinks, tellingTags } from '../../src/web/views/graph/region-links.ts';
import { borders, buildRegionMap, hubOf, outlineOf, type RegionMap } from '../../src/web/views/graph/regions.ts';
import { DEFAULT_GRAPH } from '../../src/web/app/store.ts';
import { link, relation, webModel, webPage } from './model.ts';

/** `size` pages: the hub, linked to all twice as strongly, and the others linked to the next four. */
function cluster(name: string, size: number): { pages: Page[]; links: Link[] } {
  const ids = Array.from({ length: size }, (_v, i) => `entities/${name}${i ? `-${i}` : ''}`);
  const links = ids.flatMap((a, i) =>
    ids.slice(i + 1, i === 0 ? undefined : i + 5).map((b) => link(a, b, null, { body: i === 0 ? 3 : 1 })),
  );
  return { pages: ids.map((id) => webPage(id)), links };
}

function mapOf(pages: Page[], links: Link[]) {
  const derived = derive(webModel({ pages, links }));
  return buildRegionMap(buildGraph(derived), derived);
}

const [garden, kitchen, attic] = [cluster('garden', 12), cluster('kitchen', 9), cluster('attic', 6)];
const pages = [...garden.pages, ...kitchen.pages, ...attic.pages];
const links = [
  ...garden.links,
  ...kitchen.links,
  ...attic.links,
  link('entities/garden-3', 'entities/kitchen-2', null),
  link('entities/garden-4', 'entities/kitchen-5', null),
  link('entities/kitchen-1', 'entities/attic-1', null),
];
const house = mapOf(pages, links);

describe('regions', () => {
  it('groups the pages by their links, largest region first, named after its most connected page', () => {
    expect(house.regions.map((r) => [r.name, r.pages.length])).toEqual([
      ['garden', 12],
      ['kitchen', 9],
      ['attic', 6],
    ]);
  });

  it('counts the links inside a region and towards the others', () => {
    const [g, k, a] = house.regions;
    expect(g?.links).toBe(garden.links.length);
    expect(k?.ties).toMatchObject([
      { region: 0, links: 2 },
      { region: 2, links: 1 },
    ]);
    expect(a?.ties).toMatchObject([{ region: 1, links: 1 }]);
    // A tie is as strong from both of its regions.
    expect(k?.ties[1]?.strength).toBe(a?.ties[0]?.strength);
  });

  it('does not depend on the order of pages and links', () => {
    const again = mapOf([...pages].reverse(), [...links].reverse());
    expect(again.regions).toEqual(house.regions);
    expect(again.cells.get('entities/attic-2')).toEqual(house.cells.get('entities/attic-2'));
  });

  it('leaves out archived pages, rollups, indexes and pages without links', () => {
    const extra = [
      webPage('entities/old', { indexed: false }),
      webPage('folds/roll', { kind: 'fold' }),
      webPage('index', { kind: 'nav' }),
      webPage('entities/alone'),
    ];
    const toGarden = extra.slice(0, 3).map((p) => link(p.id, 'entities/garden', null));
    const map = mapOf([...pages, ...extra], [...links, ...toGarden]);
    expect([...map.cells.keys()].sort()).toEqual(pages.map((p) => p.id).sort());
  });

  it('joins a tiny group to the one it is tied to, and keeps one tied to nothing', () => {
    const pair = [webPage('entities/shed'), webPage('entities/fence')];
    const tied = [link('entities/shed', 'entities/fence', null, { body: 9 }), link('entities/shed', 'entities/garden-7', null)];
    expect(mapOf([...pages, ...pair], [...links, ...tied]).regions[0]?.pages).toContain('entities/fence');
    expect(mapOf([...pages, ...pair], [...links, ...tied.slice(0, 1)]).regions.at(-1)?.pages.length).toBe(2);
  });

  it('is empty for a vault without links', () => {
    expect(mapOf([webPage('entities/a')], [])).toMatchObject({ regions: [], cells: new Map() });
  });

  it('names a region after a lasting page, not a dated report', () => {
    expect(hubOf(['meta/2026-01-02-review', 'entities/garden'])).toBe('entities/garden');
    expect(hubOf(['meta/2026-01-02-review'])).toBe('meta/2026-01-02-review');
  });

  it('names a region after the better known of two pages that are level inside it', () => {
    // Both hubs reach the same six pages, one with a hair more; only the other is linked from outside.
    const around = Array.from({ length: 6 }, (_v, i) => webPage(`entities/shelf-${i}`));
    const hubs = [webPage('entities/drawer'), webPage('entities/pantry')];
    const inside = around.flatMap((p) => hubs.map((h) => link(h.id, p.id, null, { body: 3 })));
    const hair = link('entities/drawer', 'entities/shelf-0', null, { body: 4 });
    const both = [...inside.filter((l) => !(l.source === hair.source && l.target === hair.target)), hair];
    const named = (extra: Link[]): (string | undefined)[] =>
      mapOf([...pages, ...around, ...hubs], [...links, ...both, ...extra])
        .regions.filter((r) => r.pages.includes('entities/drawer'))
        .map((r) => r.name);
    expect(named([])).toEqual(['drawer']);
    expect(named([link('entities/garden-5', 'entities/pantry', null)])).toEqual(['pantry']);
    // Better known, but not level inside: the region keeps its own hub.
    hair.body = 6;
    expect(named([link('entities/garden-5', 'entities/pantry', null)])).toEqual(['drawer']);
  });
});

describe('cells', () => {
  it('holds each page inside its own cell', () => {
    for (const cell of house.cells.values()) {
      expect(polygonContains(outlineOf(cell), cell.center)).toBe(true);
      expect(cell.room).toBeGreaterThan(10);
      expect(Math.abs(polygonArea(outlineOf(cell)))).toBeGreaterThan(300);
    }
  });

  it('draws the same line on both sides of every border', () => {
    const line = (points: [number, number][]): string => points.map((p) => p.map((v) => v.toFixed(3)).join()).join(' ');
    for (const cell of house.cells.values())
      for (const side of cell.sides) {
        if (side.across === null) continue;
        const back = house.cells.get(side.across)?.sides.filter((s) => s.across === cell.page) ?? [];
        expect(back.map((s) => line([...s.points].reverse()))).toContain(line(side.points));
      }
  });
});

describe('borders', () => {
  const region = (id: string): number | null => house.cells.get(id)?.region ?? null;
  const sides = [...house.cells.values()].flatMap((c) => c.sides.map((s) => ({ from: c.page, ...s })));

  it('are the coast and the lines between regions, each drawn once', () => {
    const inland = sides.filter((s) => s.across !== null && region(s.across) !== region(s.from)).length;
    expect(borders(house).coast.length).toBe(sides.filter((s) => s.across === null).length);
    expect(borders(house).inland.length).toBe(inland / 2);
  });

  it('follow the pages drawn: one that is missing leaves water behind', () => {
    const around = house.cells.get('entities/garden')?.sides.filter((s) => s.across !== null).length ?? 0;
    const own = house.cells.get('entities/garden')?.sides.filter((s) => s.across === null).length ?? 0;
    expect(borders(house, (id) => id !== 'entities/garden').coast.length).toBe(borders(house).coast.length + around - own);
    expect(borders(house, () => false)).toEqual({ coast: [], inland: [] });
  });
});

const centers = (map: RegionMap) => [...map.cells.values()].map((c) => [c.page, ...c.center.map((v) => v.toFixed(6))].join(' ')).sort();

describe('the remembered shape', () => {
  const input = (list: Page[], joins: Link[]) => {
    const derived = derive(webModel({ pages: list, links: joins }));
    return [buildGraph(derived), derived] as const;
  };
  const first = recallMap(...input(pages, links), null);

  it('is the same map again for the same links', () => {
    const again = recallMap(...input([...pages].reverse(), links), first.memory);
    expect(centers(again.map)).toEqual(centers(first.map));
    expect(again.memory.key).toBe(first.memory.key);
  });

  it('hardly moves for a new page, and draws from nothing only when asked', () => {
    const more = input([...pages, webPage('entities/lamp')], [...links, link('entities/lamp', 'entities/attic', null)]);
    const next = recallMap(...more, first.memory);
    expect(next.memory.key).not.toBe(first.memory.key);
    expect(next.map.cells.has('entities/lamp')).toBe(true);
    const moves = [...first.map.cells.values()].map((c) => {
      const now = next.map.cells.get(c.page)?.center ?? [Infinity, Infinity];
      return Math.hypot(now[0] - c.center[0], now[1] - c.center[1]) / c.room;
    });
    expect(moves.sort((a, b) => a - b)[Math.floor(moves.length / 2)]).toBeLessThan(1);
  });
});

describe('the pages of the map', () => {
  it('are known without drawing it', () => {
    const list = [...pages, webPage('entities/alone'), webPage('index', { kind: 'nav' }), webPage('entities/old', { indexed: false })];
    const joins = [...links, link('index', 'entities/alone', null), link('entities/old', 'entities/attic', null)];
    const derived = derive(webModel({ pages: list, links: joins }));
    const cells = buildRegionMap(buildGraph(derived), derived).cells;
    expect(list.map((p) => p.id).filter((id) => hasCell(derived, id))).toEqual(list.map((p) => p.id).filter((id) => cells.has(id)));
    expect(cells.has('entities/alone')).toBe(false);
  });
});

describe('a redraw', () => {
  it('is undone in its own vault only', () => {
    const vault = (root: string) => {
      const model = webModel({ pages, links });
      return derive({ ...model, vault: { ...model.vault, root } });
    };
    const [one, other] = [vault('/one'), vault('/other')];
    remembered(one);
    redrawMap();
    const redrawn = centers(remembered(one).map);
    const theirs = centers(remembered(other).map);
    undoRedraw();
    expect(centers(remembered(other).map)).toEqual(theirs);
    expect(centers(remembered(one).map)).toEqual(redrawn);
  });
});

describe('what a region is about', () => {
  const pair = relation('entities/kitchen-2', 'depends_on', 'entities/garden-3', null);
  const derived = derive(webModel({ pages, links, relations: [pair] }));
  const graph = buildGraph(derived);
  const map = buildRegionMap(graph, derived);
  const region = map.regions.find((r) => r.name === 'kitchen');
  if (!region) throw new Error('no kitchen');
  const everyone = new Set(map.cells.keys());
  const about = (settings = DEFAULT_GRAPH, shown = everyone, time: number | null = null) =>
    regionLinks(region, graph, (id) => map.cells.get(id)?.region, settings, shown, time);

  it('lists the pairs that tie it to the others, typed ones first', () => {
    const { inside, ties } = about();
    expect(inside).toBe(kitchen.links.length);
    expect(ties[0]?.pairs.map((p) => p.ends)).toEqual([
      ['entities/kitchen-2', 'entities/garden-3'],
      ['entities/kitchen-5', 'entities/garden-4'],
    ]);
    expect(pairWording(ties[0]?.pairs[0] as never)).toBe('→ depends on');
  });

  it('counts under the filters, and keeps the total', () => {
    const { inside, insideTotal, ties } = about({ ...DEFAULT_GRAPH, showBodyLinks: false });
    expect([inside, insideTotal]).toEqual([0, kitchen.links.length]);
    expect([ties[0]?.pairs.length, ties[0]?.total]).toEqual([1, 2]);
  });

  it('lists only pairs that are drawn: both pages shown, and linked at the cursor of a replay', () => {
    const without = new Set([...everyone].filter((id) => id !== 'entities/garden-3'));
    expect(about(DEFAULT_GRAPH, without).ties[0]?.pairs.map((p) => p.ends)).toEqual([['entities/kitchen-5', 'entities/garden-4']]);
    const dated = derive(webModel({ pages, links, relations: [{ ...pair, since: '2026-02-01T10:00:00Z' }] }));
    const at = (day: string) =>
      regionLinks(
        region,
        buildGraph(dated),
        (id) => map.cells.get(id)?.region,
        { ...DEFAULT_GRAPH, predicate: 'depends_on' },
        everyone,
        Date.parse(day),
      ).ties[0];
    expect([at('2026-01-01')?.pairs.length, at('2026-03-01')?.pairs.length, at('2026-01-01')?.total]).toEqual([0, 1, 2]);
  });

  it('names the tags its pages share and the rest of the map does not', () => {
    const tagged = pages.map((p) => ({ ...p, tags: p.id.includes('kitchen') ? ['food', 'home'] : ['home'] }));
    const one = derive(webModel({ pages: tagged, links }));
    expect(tellingTags(region, map.cells.keys(), one)).toEqual(['food', 'home']);
    const everywhere = derive(webModel({ pages: tagged.map((p) => ({ ...p, tags: ['home'] })), links: [] }));
    expect(tellingTags({ ...region, pages: region.pages.slice(0, 2) }, map.cells.keys(), everywhere)).toEqual([]);
  });
});
