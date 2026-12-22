import forceAtlas2 from 'graphology-layout-forceatlas2';
import { describe, expect, it, vi } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { buildGraph, layoutGraph, type Positions } from '../../src/web/views/graph/build.ts';
import { link, webModel, webPage } from './model.ts';

function pairModel() {
  return webModel({
    pages: [webPage('entities/a'), webPage('entities/b')],
    links: [link('entities/a', 'entities/b', null)],
  });
}

describe('layoutGraph position bookkeeping', () => {
  it('forgets a remembered position whose page is no longer on the graph', () => {
    const graph = buildGraph(derive(pairModel()));
    const previous = new Map([['x', { x: 1, y: 1 }]]);
    expect(graph.hasNode('x')).toBe(false);

    layoutGraph(graph, previous);

    expect(previous.has('x')).toBe(false);
  });

  it('keeps a remembered position for every page still on the graph', () => {
    const graph = buildGraph(derive(pairModel()));
    const previous = new Map([
      ['entities/a', { x: 12, y: -3 }],
      ['gone', { x: 900, y: 900 }],
    ]);

    layoutGraph(graph, previous);

    expect([...previous.keys()].sort()).toEqual(['entities/a', 'entities/b']);
  });
});

const run = forceAtlas2.assign;

describe('layoutGraph stability', () => {
  // A hub with spokes, one page apart from them, and an index that links to every page.
  const ids = ['hub', 's1', 's2', 's3', 's4', 'apart'];
  function star(extra: string[] = []) {
    const pages = [...ids, ...extra].map((id) => `entities/${id}`);
    return buildGraph(
      derive(
        webModel({
          pages: [...pages.map((id) => webPage(id)), webPage('index', { kind: 'nav' })],
          links: [
            ...['s1', 's2', 's3', 's4', ...extra].map((id) => link('entities/hub', `entities/${id}`, null)),
            ...pages.map((id) => link('index', id, null)),
          ],
        }),
      ),
    );
  }
  const placed = (graph: ReturnType<typeof star>) =>
    Object.fromEntries(graph.mapNodes((id, attrs) => [id, { x: attrs.x, y: attrs.y }] as const));

  /** A laid out star, with a spoke and the index then dragged to a free spot. */
  function dragged(): Positions {
    const positions: Positions = new Map();
    layoutGraph(star(), positions);
    positions.set('entities/s1', { x: 412.34567891, y: -98.7654321 });
    positions.set('index', { x: -300.1, y: 250.2 });
    return positions;
  }

  it('leaves every page exactly where it was when nothing changed, at every visit', () => {
    const positions = dragged();
    const before = Object.fromEntries(positions);
    for (let visit = 0; visit < 3; visit++) {
      const graph = star();
      layoutGraph(graph, positions);
      expect(placed(graph)).toEqual(before);
    }
    expect(Object.fromEntries(positions)).toEqual(before);
  });

  it('places a new page near its neighbours without moving the others', () => {
    const positions = dragged();
    const before = Object.fromEntries(positions);
    const graph = star(['new']);
    layoutGraph(graph, positions);
    const { 'entities/new': fresh, ...others } = placed(graph);
    expect(others).toEqual(before);
    const distance = (a?: { x: number; y: number }, b?: { x: number; y: number }) =>
      Math.hypot((a?.x ?? Number.NaN) - (b?.x ?? Number.NaN), (a?.y ?? Number.NaN) - (b?.y ?? Number.NaN));
    expect(distance(fresh, before['entities/hub'])).toBeLessThan(distance(fresh, before['entities/s1']));
    expect(positions.get('entities/new')).toEqual(fresh);
  });

  it('holds the pages it knows still while it places a new one', () => {
    const drift: number[] = [];
    const assign = vi.spyOn(forceAtlas2, 'assign');
    assign.mockImplementation((graph, options) => {
      const before = new Map(graph.mapNodes((node, { x, y }) => [node, { x, y }]));
      run(graph, options);
      graph.forEachNode((node, { x, y }) => {
        const from = before.get(node);
        if (node !== 'entities/new') drift.push(Math.hypot(x - (from?.x ?? 0), y - (from?.y ?? 0)));
      });
    });
    layoutGraph(star(['new']), dragged());
    assign.mockRestore();
    expect(Math.max(...drift.slice(-6))).toBeLessThan(0.001);
  });

  it('recomputes the whole map on a fresh layout, dragged pages included', () => {
    const first = star();
    layoutGraph(first, new Map());
    const again = star();
    layoutGraph(again, dragged(), { fresh: true });
    expect(placed(again)).toEqual(placed(first));
  });
});
