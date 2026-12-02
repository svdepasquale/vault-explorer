import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { buildGraph, layoutGraph } from '../../src/web/views/graph/build.ts';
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
