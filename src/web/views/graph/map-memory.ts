import { create } from 'zustand';
import type { Derived } from '../../app/derived.ts';
import { hash01, buildGraph, type VaultGraph } from './build.ts';
import { buildRegionMap, linksKey, type Places, type Point, type RegionMap, tiesMeet } from './regions.ts';

// The map keeps its shape: where the pages were is remembered per vault in localStorage. The same
// links give the same map, other links move it as little as they can, and only the user has it
// drawn again from nothing.

export interface MapMemory {
  /** The links the map was drawn from (see linksKey), as a hash. */
  key: string;
  places: Places;
  /** Updates in a row that left most of the strong ties without a shared border. */
  apart: number;
}

const MEMORY_KEY = 'vault-explorer.map:';

export function loadMemory(root: string): MapMemory | null {
  try {
    const data = JSON.parse(localStorage.getItem(MEMORY_KEY + root) ?? 'null') as {
      key?: unknown;
      apart?: unknown;
      places?: Record<string, Point>;
    } | null;
    if (typeof data?.key !== 'string' || typeof data.places !== 'object') return null;
    const places = Object.entries(data.places).filter(([, p]) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    return { key: data.key, places: new Map(places), apart: typeof data.apart === 'number' ? data.apart : 0 };
  } catch {
    return null;
  }
}

export function saveMemory(root: string, { key, places, apart }: MapMemory): void {
  try {
    localStorage.setItem(MEMORY_KEY + root, JSON.stringify({ key, apart, places: Object.fromEntries(places) }));
  } catch {
    /* storage blocked: the shape lasts for this session only */
  }
}

/** The map after what is remembered, and what to remember of it. */
export function recallMap(graph: VaultGraph, derived: Derived, memory: MapMemory | null): { map: RegionMap; memory: MapMemory } {
  const links = linksKey(graph, derived);
  const key = `${links.length}:${hash01(links)}:${hash01(`${links}#`)}`;
  const same = memory?.key === key;
  const map = buildRegionMap(graph, derived, memory?.places, same);
  const apart = same ? memory.apart : memory && tiesMeet(map) === false ? memory.apart + 1 : 0;
  return { map, memory: { key, places: map.places, apart } };
}

interface Shape {
  derived: Derived;
  graph: VaultGraph;
  map: RegionMap;
  memory: MapMemory;
}

interface ShapeState {
  /** Counts the redraws and their undos: what shows the map follows it. */
  drawn: number;
  /** The map before the last redraw, of that vault, until its links change again. */
  before: { root: string; memory: MapMemory } | null;
}

const useShape = create<ShapeState>(() => ({ drawn: 0, before: null }));
let shape: Shape | null = null;

/** The graph of a model, built once: the map, its region panel and the other graphs read the same one. */
export function graphOf(derived: Derived): VaultGraph {
  return shape?.derived === derived ? shape.graph : buildGraph(derived);
}

/** The map of a model: from the session's own memory when it has one, else from the browser's. */
export function mapOf(derived: Derived): Shape {
  if (shape?.derived === derived) return shape;
  const root = derived.model.vault.root;
  const earlier = shape?.derived.model.vault.root === root ? shape.memory : loadMemory(root);
  const graph = buildGraph(derived);
  shape = { derived, graph, ...recallMap(graph, derived, earlier) };
  if (shape.memory.key !== earlier?.key) {
    saveMemory(root, shape.memory);
    // What a redraw replaced was the map of other links.
    if (useShape.getState().before?.root === root) queueMicrotask(() => useShape.setState({ before: null }));
  }
  return shape;
}

function redrawFrom(memory: MapMemory | null, undoable: boolean): void {
  if (!shape) return;
  const { root } = shape.derived.model.vault;
  const before = undoable ? { root, memory: shape.memory } : null;
  shape = { ...shape, ...recallMap(shape.graph, shape.derived, memory) };
  saveMemory(root, shape.memory);
  useShape.setState((s) => ({ drawn: s.drawn + 1, before }));
}

/** Draw the map from nothing, for the links of today. */
export const redrawMap = (): void => redrawFrom(null, true);
export const undoRedraw = (): void => {
  const { before } = useShape.getState();
  if (before && before.root === shape?.derived.model.vault.root) redrawFrom(before.memory, false);
};

/** The map of a model, following the redraws, and what the Redraw button has to know. */
export function useMap(derived: Derived): Shape & { drawn: number; canUndo: boolean; worthRedrawing: boolean } {
  const { drawn, before } = useShape();
  const current = mapOf(derived);
  return { ...current, drawn, canUndo: before?.root === derived.model.vault.root, worthRedrawing: current.memory.apart >= 2 };
}
