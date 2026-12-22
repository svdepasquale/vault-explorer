import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { GraphTooltip } from '../../src/web/views/graph/GraphTooltip.tsx';
import { link, webModel, webPage } from './model.ts';

const derived = derive(
  webModel({ pages: [webPage('entities/a'), webPage('entities/b')], links: [link('entities/a', 'entities/b', null)] }),
);
const graph = buildGraph(derived);

/** Inline style of the tooltip with the pointer at x, y on an 800 x 600 canvas. */
function styleAt(x: number, y: number, on: { node?: string; edge?: string }): string {
  const html = renderToStaticMarkup(createElement(GraphTooltip, { tooltip: { x, y, width: 800, height: 600, ...on }, derived, graph }));
  return /class="graph-tooltip" style="([^"]*)"/.exec(html)?.[1] ?? html;
}

describe('graph tooltip placement', () => {
  it('opens towards the middle of the canvas from every corner, for pages and edges', () => {
    for (const on of [{ node: 'entities/a' }, { edge: graph.edges()[0] as string }]) {
      expect(styleAt(100, 50, on)).toBe('left:114px;top:64px');
      expect(styleAt(790, 50, on)).toBe('right:calc(100% - 776px);top:64px');
      expect(styleAt(100, 590, on)).toBe('left:114px;bottom:calc(100% - 576px)');
      expect(styleAt(790, 590, on)).toBe('right:calc(100% - 776px);bottom:calc(100% - 576px)');
    }
  });
});
