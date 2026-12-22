import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { useDerived } from '../../app/derived.ts';
import { formatDate, plural, shortLabel } from '../../app/format.ts';
import { PALETTES } from '../../app/palette.ts';
import { useStore } from '../../app/store.ts';
import { usePalette } from '../../app/theme.ts';
import { buildGraph, layoutGraph, loadPositions, savePositions, type Positions } from './build.ts';
import { GraphControls } from './GraphControls.tsx';
import { GraphLegend } from './GraphLegend.tsx';
import { buildRegionMap } from './regions.ts';
import { Sigma2D } from './Sigma2D.tsx';
import { computeVisible, edgeVisibility, litPages, type StyleContext } from './style.ts';
import { TimeBar } from './TimeBar.tsx';

// three.js is only fetched when the 3D mode is opened.
const Graph3D = lazy(() => import('./Graph3D.tsx'));
const RegionMap = lazy(() => import('./RegionMap.tsx'));

// Layout positions per vault root: shared by view switches, persisted across launches.
const positionCache = new Map<string, Positions>();

function positionsFor(root: string): Positions {
  let positions = positionCache.get(root);
  if (!positions) {
    positions = loadPositions(root);
    positionCache.set(root, positions);
  }
  return positions;
}

export default function GraphView() {
  const derived = useDerived();
  const settings = useStore((s) => s.graph);
  const selected = useStore((s) => s.selected);
  const asked = useStore((s) => s.highlight);
  const time = useStore((s) => s.timeCursor);
  const setHighlight = useStore((s) => s.setHighlight);
  const updateGraph = useStore((s) => s.updateGraph);
  const palette = usePalette();
  const [layoutTick, setLayoutTick] = useState(0);
  const cameraRef = useRef<{ fit: () => void } | null>(null);
  const onReady = useCallback((api: { fit: () => void } | null) => {
    cameraRef.current = api;
  }, []);

  const root = derived?.model.vault.root ?? '';
  const positions = useMemo(() => positionsFor(root), [root]);
  const graph = useMemo(() => {
    if (!derived) return null;
    const g = buildGraph(derived);
    layoutGraph(g, positions);
    savePositions(root, positions);
    return g;
  }, [derived, positions, root]);

  const mapped = settings.dimension === 'map';
  const map = useMemo(() => (graph && derived && mapped ? buildRegionMap(graph, derived) : null), [graph, derived, mapped]);

  const visible = useMemo(() => {
    if (!graph || !derived) return new Set<string>();
    if (!map) return computeVisible(graph, derived, settings, selected, time);
    // The neighbourhood of a page that is not on the map would leave a few cells, or none, and nothing to say why.
    const narrowed = selected !== null && map.cells.has(selected) ? settings : { ...settings, focusDepth: 0 };
    return new Set([...computeVisible(graph, derived, narrowed, selected, time)].filter((id) => map.cells.has(id)));
  }, [graph, derived, settings, selected, time, map]);
  const highlight = useMemo(() => (derived ? litPages(asked, derived, visible) : null), [asked, derived, visible]);

  const ctx = useMemo<Omit<StyleContext, 'hovered' | 'near'> | null>(
    () => (derived ? { derived, settings, selected, highlight, palette, time, visible } : null),
    [derived, settings, selected, highlight, palette, time, visible],
  );

  // The galaxy is drawn on a dark field in both themes, so it always takes the dark palette.
  const galaxy = settings.dimension === '3d' && settings.look === 'galaxy';
  const ctx3d = useMemo(() => (ctx && galaxy ? { ...ctx, palette: PALETTES.dark } : ctx), [ctx, galaxy]);

  // Focus only applies when the selected page is on the graph (not before its birth in time travel).
  const focusApplied = settings.focusDepth > 0 && !!selected && visible.has(selected);

  const visibleEdges = useMemo(() => {
    if (!graph) return 0;
    return graph.filterEdges((_e, attrs, s, t) => {
      if (!visible.has(s) || !visible.has(t)) return false;
      const v = edgeVisibility(attrs, settings, time);
      return v.typed || v.body;
    }).length;
  }, [graph, visible, settings, time]);

  const relayout = (): void => {
    if (!graph) return;
    positions.clear();
    layoutGraph(graph, positions, { fresh: true });
    savePositions(root, positions);
    setLayoutTick((t) => t + 1);
  };

  if (!derived || !graph || !ctx || !ctx3d) return null;

  return (
    <div className="graph-view">
      {settings.dimension === '3d' ? (
        <Suspense fallback={<div className="app-empty">Loading 3D…</div>}>
          <Graph3D key={settings.look} look={settings.look} graph={graph} ctx={ctx3d} positions={positions} onReady={onReady} />
        </Suspense>
      ) : map ? (
        <Suspense fallback={<div className="app-empty">Loading the map…</div>}>
          <RegionMap graph={graph} map={map} ctx={ctx} onReady={onReady} />
        </Suspense>
      ) : (
        <Sigma2D
          graph={graph}
          ctx={ctx}
          positions={positions}
          onPositionsChange={() => savePositions(root, positions)}
          layoutTick={layoutTick}
          onReady={onReady}
        />
      )}
      <GraphControls visibleNodes={visible.size} visibleEdges={visibleEdges} onFit={() => cameraRef.current?.fit()} onRelayout={relayout} />
      <GraphLegend visible={visible} map={map} />
      {highlight && (
        <div className="graph-banner" role="status">
          {'query' in highlight ? (
            <span>
              Recall lens: <strong>“{highlight.query}”</strong> — {plural(Object.keys(highlight.ranks).length, 'page')}
            </span>
          ) : (
            <span>
              Changed since <strong>{formatDate(highlight.since)}</strong> —{' '}
              {plural(Object.keys(highlight.ranks).filter((id) => visible.has(id)).length, 'page')}
            </span>
          )}
          <button type="button" className="btn btn-small" onClick={() => setHighlight(null)}>
            Clear
          </button>
        </div>
      )}
      {focusApplied && selected && !highlight && (
        <div className="graph-banner" role="status">
          <span>
            Focus: {settings.focusDepth}-hop neighbourhood of <strong>{shortLabel(selected)}</strong>
          </span>
          <button type="button" className="btn btn-small" onClick={() => updateGraph({ focusDepth: 0 })}>
            Show all
          </button>
        </div>
      )}
      {time !== null && !highlight && !focusApplied && (
        <div className="graph-banner" role="status">
          <span>
            The vault as of <strong>{formatDate(new Date(time).toISOString())}</strong> — new pages are labelled
          </span>
        </div>
      )}
      <TimeBar visibleNodes={visible.size} visibleEdges={visibleEdges} />
    </div>
  );
}
