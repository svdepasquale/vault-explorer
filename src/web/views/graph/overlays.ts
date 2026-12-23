import { type RefObject, useLayoutEffect, useState } from 'react';
import type { Box } from './labels.ts';

/** What the names keep clear of: every element over the graph that carries this attribute. */
export const OVER_GRAPH = { 'data-over-graph': '' };

const same = (a: Box[], b: Box[]): boolean =>
  a.length === b.length && a.every((x, i) => x.x === b[i]?.x && x.y === b[i]?.y && x.w === b[i]?.w && x.h === b[i]?.h);

/** Where the cards lie over the graph, in its own coordinates, kept up to date as they open, close and grow. */
export function useOverlays(ref: RefObject<HTMLElement | null>): Box[] {
  const [boxes, setBoxes] = useState<Box[]>([]);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!view) return;
    const resize = new ResizeObserver(() => measure());
    const watched = new Set<Element>();
    const measure = (): void => {
      const origin = view.getBoundingClientRect();
      const cards = [...view.querySelectorAll('[data-over-graph]')];
      for (const card of cards) if (!watched.has(card)) resize.observe(card);
      for (const card of cards) watched.add(card);
      const next = cards.map((card) => {
        const r = card.getBoundingClientRect();
        return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
      });
      setBoxes((before) => (same(before, next) ? before : next));
    };
    // A card opens inside its own block (the controls) or next to it; the names come and go all the time.
    const watch = (): void => {
      changes.observe(view, { childList: true });
      for (const child of view.children)
        if (!child.classList.contains('graph-canvas')) changes.observe(child, { childList: true, subtree: true });
    };
    const changes = new MutationObserver(() => {
      watch();
      measure();
    });
    resize.observe(view);
    watch();
    measure();
    return () => {
      resize.disconnect();
      changes.disconnect();
    };
  });
  return boxes;
}
