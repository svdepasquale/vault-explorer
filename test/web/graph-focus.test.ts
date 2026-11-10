import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { PALETTES } from '../../src/web/app/palette.ts';
import { DEFAULT_GRAPH, type GraphSettings } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { computeVisible, nodeLook, withHover } from '../../src/web/views/graph/style.ts';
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
    { derived, settings, selected: null, highlight: null, palette: PALETTES.light, time, visible },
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
