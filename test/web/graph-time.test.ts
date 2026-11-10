import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { DEFAULT_GRAPH, type GraphSettings } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { edgeVisibility } from '../../src/web/views/graph/style.ts';
import { link, relation, webModel, webPage } from './model.ts';

const settings = (patch: Partial<GraphSettings> = {}): GraphSettings => ({ ...DEFAULT_GRAPH, hiddenKinds: [], ...patch });
const at = (iso: string): number => Date.parse(iso);

// a and b are linked in the body from February; a declares depends_on b in May.
function pairGraph() {
  const model = webModel({
    pages: [
      webPage('entities/a', { git: { first: '2026-01-10T10:00:00Z', last: null, commits: [] } }),
      webPage('entities/b', { git: { first: '2026-01-12T10:00:00Z', last: null, commits: [] } }),
    ],
    links: [link('entities/a', 'entities/b', '2026-02-01T10:00:00Z')],
    relations: [relation('entities/a', 'depends_on', 'entities/b', '2026-05-08T10:00:00Z')],
  });
  const graph = buildGraph(derive(model));
  return graph.getEdgeAttributes(graph.edges()[0] as string);
}

describe('edgeVisibility under time travel', () => {
  it('shows the body link from its own date, the relation only from its own', () => {
    const attrs = pairGraph();
    expect(attrs.since).toBe(at('2026-02-01T10:00:00Z'));
    expect(edgeVisibility(attrs, settings(), at('2026-03-01T00:00:00Z'))).toEqual({ typed: false, body: true });
    expect(edgeVisibility(attrs, settings(), at('2026-06-01T00:00:00Z'))).toEqual({ typed: true, body: true });
    expect(edgeVisibility(attrs, settings(), at('2026-01-20T00:00:00Z'))).toEqual({ typed: false, body: false });
  });

  it('does not match a predicate filter before the relation was declared', () => {
    const attrs = pairGraph();
    const only = settings({ predicate: 'depends_on' });
    expect(edgeVisibility(attrs, only, at('2026-03-01T00:00:00Z'))).toEqual({ typed: false, body: false });
    expect(edgeVisibility(attrs, only, at('2026-06-01T00:00:00Z'))).toEqual({ typed: true, body: false });
  });

  it('does not show a body edge from the relation date when the body link is younger', () => {
    const model = webModel({
      pages: [webPage('entities/a'), webPage('entities/b')],
      links: [link('entities/a', 'entities/b', '2026-07-01T10:00:00Z')],
      relations: [relation('entities/a', 'depends_on', 'entities/b', '2026-05-08T10:00:00Z')],
    });
    const graph = buildGraph(derive(model));
    const attrs = graph.getEdgeAttributes(graph.edges()[0] as string);
    const bodyOnly = settings({ showRelations: false });
    expect(edgeVisibility(attrs, bodyOnly, at('2026-06-01T00:00:00Z'))).toEqual({ typed: false, body: false });
    expect(edgeVisibility(attrs, bodyOnly, at('2026-07-02T00:00:00Z'))).toEqual({ typed: false, body: true });
  });

  it('dates an undated relation from the younger page birth', () => {
    const model = webModel({
      pages: [
        webPage('entities/a', { git: { first: '2026-01-10T10:00:00Z', last: null, commits: [] } }),
        webPage('entities/b', { git: { first: '2026-04-01T10:00:00Z', last: null, commits: [] } }),
      ],
      relations: [relation('entities/a', 'part_of', 'entities/b', null)],
    });
    const graph = buildGraph(derive(model));
    const attrs = graph.getEdgeAttributes(graph.edges()[0] as string);
    expect(attrs.typedSince).toBe(at('2026-04-01T10:00:00Z'));
    expect(attrs.bodySince).toBeNull();
    expect(edgeVisibility(attrs, settings(), at('2026-03-01T00:00:00Z')).typed).toBe(false);
    expect(edgeVisibility(attrs, settings(), at('2026-04-02T00:00:00Z')).typed).toBe(true);
  });
});
