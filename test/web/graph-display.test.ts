import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { PALETTES } from '../../src/web/app/palette.ts';
import { DEFAULT_GRAPH, type GraphSettings } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { edgeDisplay, nodeDisplay } from '../../src/web/views/graph/display.ts';
import { computeVisible, type LitPages, withHover } from '../../src/web/views/graph/style.ts';
import { link, relation, webModel, webPage } from './model.ts';

// a is hosted on b, which is a part of a; a links to c; d stands alone; index is a navigation page.
const derived = derive(
  webModel({
    pages: [
      webPage('entities/a'),
      webPage('entities/b'),
      webPage('entities/c'),
      webPage('entities/d'),
      webPage('index', { type: 'meta', kind: 'nav' }),
    ],
    links: [link('entities/a', 'entities/c', null, { body: 3 }), link('index', 'entities/a', null)],
    relations: [relation('entities/a', 'hosted_on', 'entities/b', null), relation('entities/b', 'part_of', 'entities/a', null)],
  }),
);
const graph = buildGraph(derived);
const palette = PALETTES.light;

function view({
  settings = {},
  selected = null,
  hovered = null,
  highlight = null,
}: {
  settings?: Partial<GraphSettings>;
  selected?: string | null;
  hovered?: string | null;
  highlight?: LitPages | null;
}) {
  const all: GraphSettings = { ...DEFAULT_GRAPH, ...settings };
  const visible = computeVisible(graph, derived, all, selected, null);
  const style = withHover(graph, { derived, settings: all, selected, highlight, palette, usage: null, time: null, visible }, hovered);
  return {
    node: (id: string) => nodeDisplay(id, graph.getNodeAttributes(id), style),
    edge: (a: string, b: string) => {
      const key = graph.edge(a, b) ?? graph.edge(b, a);
      return edgeDisplay(graph.getEdgeAttributes(key), graph.source(key), graph.target(key), style);
    },
  };
}

describe('a page as sigma draws it', () => {
  it('hides the pages the filters leave out', () => {
    expect(view({}).node('index')).toEqual({ visibility: 'hidden' });
    expect(view({ settings: { hiddenKinds: [] } }).node('index').visibility).not.toBe('hidden');
  });

  it('leaves the names to the pointer, or to the room there is', () => {
    expect(view({}).node('entities/a')).toMatchObject({ label: 'a', labelVisibility: 'hidden' });
    expect(view({ settings: { labels: 'always' } }).node('entities/a').labelVisibility).toBe('auto');
  });

  it('keeps the names off the layers sigma draws', () => {
    expect(view({ settings: { labels: 'always' } }).node('entities/a').labelDepth).toBe('names');
  });

  it('puts the hovered page and its neighbours over the others', () => {
    const plain = view({}).node('entities/a').zIndex ?? 0;
    const v = view({ hovered: 'entities/a' });
    expect(v.node('entities/a').zIndex).toBeGreaterThan(plain);
    expect(v.node('entities/c').zIndex).toBeGreaterThan(plain);
  });

  it('names the hovered page and its neighbours, and fades the others without a name', () => {
    const v = view({ hovered: 'entities/a' });
    expect(v.node('entities/a').labelVisibility).toBe('visible');
    expect(v.node('entities/c').labelVisibility).toBe('visible');
    expect(v.node('entities/d')).toMatchObject({ label: null, color: palette.dim, zIndex: 0 });
  });

  it('gives recall hits their rank and a larger node', () => {
    const v = view({ highlight: { query: 'q', ranks: { 'entities/c': [2] } } });
    expect(v.node('entities/c')).toMatchObject({ label: '#2 c', labelVisibility: 'visible' });
    expect(v.node('entities/c').size).toBe(graph.getNodeAttribute('entities/c', 'size') + 3);
  });
});

describe('an edge as sigma draws it', () => {
  it('puts the arrowheads where the relations drawn point', () => {
    const heads = (predicate: string | null) => {
      const { head, tail } = view({ settings: { predicate } }).edge('entities/a', 'entities/b');
      return { head, tail };
    };
    expect(heads('hosted_on')).toEqual({ head: 'arrow', tail: 'none' });
    expect(heads('part_of')).toEqual({ head: 'none', tail: 'arrow' });
    expect(heads(null)).toEqual({ head: 'arrow', tail: 'arrow' });
  });

  it('draws a body link as a plain line, thicker with more links and under the relations', () => {
    const v = view({});
    const body = v.edge('entities/a', 'entities/c');
    const typed = v.edge('entities/a', 'entities/b');
    expect(body).toMatchObject({ head: 'none', tail: 'none', size: 2 * 1.1, color: palette.bodyEdge });
    expect(typed).toMatchObject({ size: 2 * 1.6, color: palette.typedEdge });
    expect(body.zIndex).toBeLessThan(typed.zIndex ?? 0);
  });

  it('hides what the edge filters leave out, and fades what the pointer leaves out', () => {
    expect(view({ settings: { showBodyLinks: false } }).edge('entities/a', 'entities/c')).toEqual({ visibility: 'hidden' });
    expect(view({ hovered: 'entities/d' }).edge('entities/a', 'entities/c')).toMatchObject({ color: palette.dimEdge, zIndex: 0 });
  });
});
