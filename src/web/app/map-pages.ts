import type { Derived } from './derived.ts';

// Which pages the Map can draw, for the views that send the reader there without building it.

/** The map shows what the vault knows today: archived pages, old rollups and indexes stay off it. */
export function onMap(derived: Derived, id: string): boolean {
  const page = derived.pageById.get(id);
  return page?.indexed === true && page.kind !== 'nav' && page.kind !== 'fold';
}

/** Whether a page has a cell there: it also takes a link to another page of the map. */
export const hasCell = (derived: Derived, id: string): boolean =>
  onMap(derived, id) && [...(derived.neighbors.get(id) ?? [])].some((other) => other !== id && onMap(derived, other));
