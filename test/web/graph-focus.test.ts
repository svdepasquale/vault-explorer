import { describe, expect, it } from 'vitest';
import type { Page } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { PALETTES } from '../../src/web/app/palette.ts';
import { DEFAULT_GRAPH, type GraphSettings } from '../../src/web/app/store.ts';
import { buildGraph, type EdgeAttrs } from '../../src/web/views/graph/build.ts';
import {
  computeVisible,
  edgeColor,
  edgeVisibility,
  focusReach,
  nodeLook,
  pagesShown,
  type StyleContext,
  withHover,
} from '../../src/web/views/graph/style.ts';
import { link, relation, webModel, webPage } from './model.ts';

const born = (iso: string) => ({ git: { first: iso, last: null, commits: [] } });

// x links to y in the body from May and declares part_of z from February; all born in January.
const model = webModel({
  pages: [
    webPage('entities/x', born('2026-01-02T00:00:00Z')),
    webPage('entities/y', born('2026-01-03T00:00:00Z')),
    webPage('entities/z', born('2026-01-04T00:00:00Z')),
  ],
  links: [link('entities/x', 'entities/y', '2026-05-01T00:00:00Z')],
  relations: [relation('entities/x', 'part_of', 'entities/z', '2026-02-01T00:00:00Z')],
});
const derived = derive(model);
const graph = buildGraph(derived);

function lookOf(id: string, settings: GraphSettings, time: number | null) {
  const visible = computeVisible(graph, derived, settings, null, time);
  const ctx = withHover(
    graph,
    { derived, settings, selected: null, highlight: null, palette: PALETTES.light, usage: null, time, visible },
    'entities/x',
  );
  const page = derived.pageById.get(id);
  if (!page) throw new Error(id);
  return nodeLook(page, ctx);
}

describe('hover highlight', () => {
  const settings: GraphSettings = { ...DEFAULT_GRAPH, hiddenKinds: [] };

  it('highlights a neighbour joined by a drawn edge', () => {
    expect(lookOf('entities/y', settings, null).dimmed).toBe(false);
    expect(lookOf('entities/z', settings, null).dimmed).toBe(false);
  });

  it('dims a neighbour whose only edge does not exist yet at the time cursor', () => {
    const march = Date.parse('2026-03-01T00:00:00Z');
    expect(lookOf('entities/y', settings, march).dimmed).toBe(true);
    expect(lookOf('entities/z', settings, march).dimmed).toBe(false);
  });

  it('dims neighbours joined only by edges the filters hide', () => {
    expect(lookOf('entities/y', { ...settings, predicate: 'part_of' }, null).dimmed).toBe(true);
    expect(lookOf('entities/z', { ...settings, showRelations: false }, null).dimmed).toBe(true);
  });
});

describe('one predicate', () => {
  it('shows its relations also when the typed ones are switched off', () => {
    const attrs = graph.getEdgeAttributes(graph.edges('entities/x', 'entities/z')[0] as string);
    const only = { ...DEFAULT_GRAPH, showRelations: false, predicate: attrs.predicates[0] ?? null };
    expect(edgeVisibility(attrs, only, null)).toEqual({ typed: true, body: false });
    expect(edgeVisibility(attrs, { ...only, predicate: null }, null).typed).toBe(false);
  });
});

describe('focus on a neighbourhood', () => {
  // a chain a - b - c - d: at two hops from a, c is in and d is out.
  const chain = derive(
    webModel({
      pages: ['a', 'b', 'c', 'd'].map((id) => webPage(`entities/${id}`)),
      links: [link('entities/a', 'entities/b', null), link('entities/b', 'entities/c', null), link('entities/c', 'entities/d', null)],
    }),
  );
  const chainGraph = buildGraph(chain);

  function at(focusDepth: number, hovered: string | null, patch: Partial<GraphSettings> = {}) {
    const settings: GraphSettings = { ...DEFAULT_GRAPH, focusDepth, ...patch };
    const visible = computeVisible(chainGraph, chain, settings, 'entities/a', null);
    const base = {
      derived: chain,
      settings,
      selected: 'entities/a',
      highlight: null,
      palette: PALETTES.light,
      usage: null,
      time: null,
      visible,
    };
    const ctx = withHover(chainGraph, base, hovered);
    const looks = Object.fromEntries([...visible].map((id) => [id.at(-1), nodeLook(chain.pageById.get(id) as Page, ctx)]));
    const edge = chainGraph.getEdgeAttributes('entities/b', 'entities/c');
    return { looks, edge: edgeColor(edge, false, 'entities/b', 'entities/c', ctx) };
  }

  it('draws the pages and edges past the first hop in full', () => {
    const { looks, edge } = at(2, null);
    expect(Object.keys(looks)).toEqual(['a', 'b', 'c']);
    expect(looks['c']).toMatchObject({ color: PALETTES.light.kind.entity, dimmed: false });
    expect(edge).toEqual({ color: PALETTES.light.bodyEdge, dimmed: false });
  });

  it('names only the direct neighbours by itself', () => {
    const { looks } = at(2, null);
    expect([looks['a'], looks['b'], looks['c']].map((l) => l?.forceLabel)).toEqual([true, true, false]);
  });

  it('dims around the page under the pointer, as on the whole graph', () => {
    const { looks, edge } = at(3, 'entities/d');
    expect(['a', 'b', 'c', 'd'].map((id) => looks[id]?.dimmed)).toEqual([true, true, false, false]);
    expect(edge.dimmed).toBe(true);
  });

  it('still fades the pages without the highlighted tag', () => {
    const { looks } = at(2, null, { colorBy: 'emphasis', emphasis: { field: 'tag', value: 'none' } });
    expect(looks['c']).toMatchObject({ color: PALETTES.light.dim, dimmed: true });
  });
});

describe('one-sided colour', () => {
  // The pair carries a complete hosted_on and a one-sided monitored_by; filtering to hosted_on must not tint it warning.
  const attrs: EdgeAttrs = {
    relations: [
      relation('a', 'hosted_on', 'b', null, { expectedOnFrom: true, expectedOnTo: true, declaredOnFrom: true, declaredOnTo: true }),
      relation('a', 'monitored_by', 'b', null, { expectedOnTo: true, declaredOnTo: false }),
    ],
    predicates: ['hosted_on', 'monitored_by'],
    body: 0,
    related: false,
    since: null,
    typedSince: null,
    predicateSince: { hosted_on: null, monitored_by: null },
    bodySince: null,
    weight: 2,
    size: 1.6,
    color: '#888888',
    type: 'arrow',
  };
  const palette = PALETTES.light;

  function colorUnder(settings: GraphSettings, time: number | null): string {
    const ctx: StyleContext = {
      derived,
      settings,
      selected: null,
      highlight: null,
      palette,
      usage: null,
      hovered: null,
      near: new Set(),
      time,
      visible: new Set(),
    };
    return edgeColor(attrs, true, 'a', 'b', ctx).color;
  }

  it('tints a drawn relation one-sided only from the relations actually drawn', () => {
    const filtered: GraphSettings = { ...DEFAULT_GRAPH, predicate: 'hosted_on', showAsymmetric: true };
    expect(colorUnder(filtered, null)).toBe(palette.typedEdge);
  });
});

describe('focusReach', () => {
  const chain = derive(
    webModel({
      pages: ['a', 'b', 'c', 'd'].map((id) => webPage(`entities/${id}`)),
      links: [link('entities/a', 'entities/b', null), link('entities/b', 'entities/c', null), link('entities/c', 'entities/d', null)],
    }),
  );
  const reach = (focusDepth: number, selected: string | null, hidden?: string) => {
    const shown = pagesShown(chain, DEFAULT_GRAPH, selected, null);
    if (hidden) shown.delete(hidden);
    const reached = focusReach(buildGraph(chain), shown, { ...DEFAULT_GRAPH, focusDepth }, selected, null);
    return reached && [...reached].map(([id, d]) => `${id.at(-1)}${d}`).join(' ');
  };

  it('says how far each page is from the focused one', () => {
    expect([reach(1, 'entities/a'), reach(2, 'entities/a'), reach(3, 'entities/b')]).toEqual(['a0 b1', 'a0 b1 c2', 'b0 a1 c1 d2']);
  });

  it('goes through the pages that are drawn only', () => {
    expect(reach(3, 'entities/a', 'entities/b')).toBe('a0');
  });

  it('is no focus without a depth, without a page, or on a page that is not drawn', () => {
    expect([reach(0, 'entities/a'), reach(1, null), reach(1, 'entities/a', 'entities/a')]).toEqual([null, null, null]);
  });
});
