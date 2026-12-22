import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { DEFAULT_GRAPH, type GraphSettings } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { edgeArrow, edgeVisibility } from '../../src/web/views/graph/style.ts';
import { relation, webModel, webPage } from './model.ts';

const only = (predicate: string | null): GraphSettings => ({ ...DEFAULT_GRAPH, predicate });

/** The pages the arrowheads of the pair's edge point at, as the renderers draw it; null when it has none. */
function pointsAt(relations: ReturnType<typeof relation>[], settings: GraphSettings, time: number | null = null): string[] | null {
  const graph = buildGraph(derive(webModel({ pages: [webPage('entities/a'), webPage('entities/b')], relations })));
  const edge = graph.edges()[0] as string;
  const attrs = graph.getEdgeAttributes(edge);
  if (!edgeVisibility(attrs, settings, time).typed) return null;
  const [source, target] = graph.extremities(edge);
  return { arrow: [target], arrowBack: [source], arrowBoth: [source, target].sort() }[edgeArrow(attrs, source, settings, time)];
}

describe('arrow direction of a page pair', () => {
  // a runs on b, and b is a part of a: one pair, two relations in opposite directions.
  const opposite = [
    relation('entities/a', 'hosted_on', 'entities/b', '2026-02-01T10:00:00Z'),
    relation('entities/b', 'part_of', 'entities/a', '2026-05-01T10:00:00Z'),
  ];

  it('follows the relation the predicate filter leaves', () => {
    expect(pointsAt(opposite, only('part_of'))).toEqual(['entities/a']);
    expect(pointsAt(opposite, only('hosted_on'))).toEqual(['entities/b']);
  });

  it('does not depend on the order of the relations in the model', () => {
    const reversed = [...opposite].reverse();
    expect(pointsAt(reversed, only('part_of'))).toEqual(['entities/a']);
    expect(pointsAt(reversed, only('hosted_on'))).toEqual(['entities/b']);
  });

  it('points both ways when the relations drawn do', () => {
    expect(pointsAt(opposite, only(null))).toEqual(['entities/a', 'entities/b']);
    const mutual = [relation('entities/a', 'depends_on', 'entities/b', null), relation('entities/b', 'depends_on', 'entities/a', null)];
    expect(pointsAt(mutual, only('depends_on'))).toEqual(['entities/a', 'entities/b']);
  });

  it('counts only the relations that exist at the time cursor', () => {
    expect(pointsAt(opposite, only(null), Date.parse('2026-03-01T00:00:00Z'))).toEqual(['entities/b']);
    expect(pointsAt(opposite, only(null), Date.parse('2026-06-01T00:00:00Z'))).toEqual(['entities/a', 'entities/b']);
  });

  it('points one way for relations in one direction only', () => {
    const same = [relation('entities/b', 'part_of', 'entities/a', null), relation('entities/b', 'depends_on', 'entities/a', null)];
    expect(pointsAt(same, only(null))).toEqual(['entities/a']);
  });
});
