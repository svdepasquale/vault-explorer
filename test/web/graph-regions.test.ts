import { polygonArea, polygonContains } from 'd3';
import { describe, expect, it } from 'vitest';
import type { Link, Page } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { borders, buildRegionMap, hubOf, nameFits, outlineOf, placeNames, representatives } from '../../src/web/views/graph/regions.ts';
import { link, webModel, webPage } from './model.ts';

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
    expect(k?.ties).toEqual([
      { region: 0, links: 2 },
      { region: 2, links: 1 },
    ]);
    expect(a?.ties).toEqual([{ region: 1, links: 1 }]);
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
    const region = house.regions[2];
    if (!region) throw new Error('no region');
    const dated = { ...region, pages: ['meta/2026-01-02-review', ...region.pages] };
    expect(representatives(dated, 2)).toEqual(region.pages.slice(0, 2));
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
    const coast = sides.filter((s) => s.across === null).length;
    const inland = sides.filter((s) => s.across !== null && region(s.across) !== region(s.from)).length;
    expect(borders(house, region).length).toBe(coast + inland / 2);
  });

  it('follow the pages shown: a hidden page leaves water behind', () => {
    const inner = sides.find((s) => s.from === 'entities/garden');
    expect(inner).toBeDefined();
    const shown = (id: string): number | null => (id === 'entities/garden' ? null : region(id));
    expect(borders(house, shown).length).toBeGreaterThan(borders(house, region).length);
    expect(borders(house, () => null)).toEqual([]);
  });
});

describe('names', () => {
  it('fit when no word has to be broken', () => {
    expect(nameFits('roof', 40)).toBe(true);
    expect(nameFits('garden-furniture', 80)).toBe(true);
    expect(nameFits('garden-furniture', 50)).toBe(false);
  });

  it('do not cover one another, the first keeps its place', () => {
    expect(
      placeNames([
        { x: 0, y: 0, text: 'garden' },
        { x: 20, y: 5, text: 'kitchen' },
        { x: 20, y: 40, text: 'attic' },
      ]),
    ).toEqual([true, false, true]);
  });
});
