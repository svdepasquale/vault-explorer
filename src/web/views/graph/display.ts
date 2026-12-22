import type { EdgeDisplayData, NodeDisplayData } from 'sigma/types';
import type { EdgeAttrs, NodeAttrs } from './build.ts';
import { edgeArrow, edgeColor, edgeVisibility, nodeLook, type StyleContext } from './style.ts';

// The rules of style.ts in sigma's own terms: what its reducers return for a page and for an edge.

export function nodeDisplay(node: string, attrs: NodeAttrs, style: StyleContext): Partial<NodeDisplayData> {
  const page = style.visible.has(node) ? style.derived.pageById.get(node) : undefined;
  if (!page) return { visibility: 'hidden' };
  const look = nodeLook(page, style);
  return {
    color: look.color,
    size: attrs.size + look.sizeBoost,
    zIndex: look.z,
    label: look.dimmed ? null : `${look.labelPrefix}${attrs.label}`,
    // 'hover' draws only forced labels: the hovered or selected page and its neighbours,
    // recall hits, pages new in time travel.
    labelVisibility: look.forceLabel ? 'visible' : style.settings.labels === 'hover' ? 'hidden' : 'auto',
    // On none of sigma's layers, so sigma picks the names that fit and Sigma2D draws them.
    labelDepth: 'names',
  };
}

export function edgeDisplay(attrs: EdgeAttrs, source: string, target: string, style: StyleContext): Partial<EdgeDisplayData> {
  const v = edgeVisibility(attrs, style.settings, style.time);
  if (!v.typed && !v.body) return { visibility: 'hidden' };
  const { color, dimmed } = edgeColor(attrs, v.typed, source, target, style);
  const arrow = v.typed ? edgeArrow(attrs, source, style.settings, style.time) : 'line';
  return {
    head: arrow === 'arrow' || arrow === 'arrowBoth' ? 'arrow' : 'none',
    tail: arrow === 'arrowBack' || arrow === 'arrowBoth' ? 'arrow' : 'none',
    // Sigma draws a line at half its size.
    size: 2 * (v.typed ? attrs.size : 0.6 + 0.25 * Math.log2(1 + attrs.body)),
    color,
    // Relations over body links, which would cut them in pieces.
    zIndex: dimmed ? 0 : v.typed ? 2 : 1,
  };
}
