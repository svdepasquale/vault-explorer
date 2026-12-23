import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { PALETTES } from '../../src/web/app/palette.ts';
import { DEFAULT_GRAPH, type GraphSettings, handToGraph, readGraph, useStore } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { computeVisible, edgeColor, focusOf, nodeLook, withHover } from '../../src/web/views/graph/style.ts';
import { link, webModel, webPage } from './model.ts';

// open links to near; far shares a tag with open, and links to plain, which has no tag.
const model = webModel({
  pages: [
    webPage('entities/open', { tags: ['demo'] }),
    webPage('entities/near'),
    webPage('entities/far', { tags: ['demo'] }),
    webPage('entities/plain'),
  ],
  links: [link('entities/open', 'entities/near', null), link('entities/far', 'entities/plain', null)],
});
const derived = derive(model);
const graph = buildGraph(derived);
const palette = PALETTES.light;
const tagged: GraphSettings = { ...DEFAULT_GRAPH, colorBy: 'emphasis', emphasis: { field: 'tag', value: 'demo' } };

function view(settings: GraphSettings, selected: string | null, hovered: string | null = null) {
  const visible = computeVisible(graph, derived, settings, selected, null);
  const ctx = withHover(graph, { derived, settings, selected, highlight: null, palette, usage: null, time: null, visible }, hovered);
  return {
    focus: focusOf(ctx),
    look: (id: string) => {
      const page = derived.pageById.get(`entities/${id}`);
      if (!page) throw new Error(id);
      return nodeLook(page, ctx);
    },
    edge: (a: string, b: string) => {
      const key = graph.edge(`entities/${a}`, `entities/${b}`) ?? graph.edge(`entities/${b}`, `entities/${a}`);
      return edgeColor(graph.getEdgeAttributes(key), false, `entities/${a}`, `entities/${b}`, ctx);
    },
  };
}

describe('highlight mode with a page open', () => {
  it('lights every page with the tag, not only the neighbours of the open page', () => {
    const v = view(tagged, 'entities/open');
    expect(v.look('far')).toMatchObject({ color: palette.accent, dimmed: false });
    expect(v.look('open')).toMatchObject({ color: palette.accent, dimmed: false });
    expect(v.look('near').dimmed).toBe(true);
    expect(v.edge('far', 'plain').dimmed).toBe(false);
  });

  it('still names the open page, even one without the tag', () => {
    expect(view(tagged, 'entities/open').look('open').forceLabel).toBe(true);
    expect(view(tagged, 'entities/plain').look('plain')).toMatchObject({ color: palette.dim, forceLabel: true, dimmed: false });
  });

  it('still follows the pointer', () => {
    const v = view(tagged, 'entities/open', 'entities/plain');
    expect(v.focus).toBe('entities/plain');
    expect(v.look('open').dimmed).toBe(true);
    expect(v.edge('open', 'near').dimmed).toBe(true);
    expect(v.look('far').dimmed).toBe(false);
  });

  it('keeps the names of the neighbours when focused on the open page', () => {
    expect(view({ ...tagged, focusDepth: 1 }, 'entities/open').look('near').forceLabel).toBe(true);
  });

  it('leaves the open page as the focus until a value is picked, and in the other color modes', () => {
    for (const settings of [DEFAULT_GRAPH, { ...tagged, emphasis: { field: 'tag', value: null } } satisfies GraphSettings]) {
      const v = view(settings, 'entities/open');
      expect(v.look('far').dimmed).toBe(true);
      expect(v.look('near')).toMatchObject({ dimmed: false, forceLabel: true });
      expect(v.edge('far', 'plain').dimmed).toBe(true);
    }
  });
});

describe('handToGraph', () => {
  beforeEach(() => {
    useStore.setState({
      view: 'overview',
      highlight: { query: 'q', ranks: { 'entities/near': [1] } },
      timeCursor: 1,
      graph: { ...DEFAULT_GRAPH, focusDepth: 2 },
    });
  });

  it('drops the lens, the time cursor and the focus that would hide what it points at', () => {
    handToGraph({ colorBy: 'emphasis', emphasis: { field: 'tag', value: 'demo' } });
    const { view: shown, highlight, timeCursor, graph: settings } = useStore.getState();
    expect({ shown, highlight, timeCursor, depth: settings.focusDepth, value: settings.emphasis.value }).toEqual({
      shown: 'graph',
      highlight: null,
      timeCursor: null,
      depth: 0,
      value: 'demo',
    });
  });

  it('sets the focus depth it is asked for', () => {
    handToGraph({ focusDepth: 1 });
    expect(useStore.getState()).toMatchObject({ view: 'graph', highlight: null, timeCursor: null, graph: { focusDepth: 1 } });
  });
});

describe('readGraph', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const saved = (graph: object): GraphSettings => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(graph) });
    return readGraph();
  };

  it('drops a saved highlight on a field that no longer exists, and keeps the other settings', () => {
    expect(saved({ labels: 'always', emphasis: { field: 'domain', value: null } })).toEqual({ ...DEFAULT_GRAPH, labels: 'always' });
  });

  it('starts every session from the map, coloured by kind', () => {
    expect(saved({ dimension: '3d', look: 'galaxy', colorBy: 'freshness', showBodyLinks: false })).toEqual({
      ...DEFAULT_GRAPH,
      showBodyLinks: false,
    });
  });

  it('keeps a saved highlight field that exists', () => {
    expect(saved({ emphasis: { field: 'status', value: null } }).emphasis.field).toBe('status');
  });
});
