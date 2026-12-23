import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { type Derived, useDerived } from '../../app/derived.ts';
import { PALETTES } from '../../app/palette.ts';
import { changedPages, commitsSince, useSeen } from '../../app/seen.ts';
import { useStore } from '../../app/store.ts';
import { usePalette } from '../../app/theme.ts';
import { threadPages } from '../../app/threads.ts';
import { useRecallUsage } from '../../app/usage.ts';
import { useWidth } from '../../app/useWidth.ts';
import { buildGraph, layoutGraph, loadPositions, savePositions, type Positions } from './build.ts';
import { GraphControls } from './GraphControls.tsx';
import { GraphLegend } from './GraphLegend.tsx';
import { GraphStrip } from './GraphStrip.tsx';
import type { MapContext } from './map-look.ts';
import { redrawMap, undoRedraw, useMap } from './map-memory.ts';
import { useOverlays } from './overlays.ts';
import type { CameraApi, Insets } from './RegionMap.tsx';
import { Sigma2D } from './Sigma2D.tsx';
import { edgeVisibility, focusReach, litPages, pagesShown, type StyleContext } from './style.ts';
import { firstBorn, TimeBar } from './TimeBar.tsx';

// three.js is only fetched when the 3D mode is opened.
const Graph3D = lazy(() => import('./Graph3D.tsx'));
const RegionMap = lazy(() => import('./RegionMap.tsx'));

/** Below these widths the cards fold into buttons, then into the smallest ones. */
const COMPACT = 1100;
const NARROW = 760;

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
  return derived && <Explore derived={derived} />;
}

function Explore({ derived }: { derived: Derived }) {
  const stored = useStore((s) => s.graph);
  const selected = useStore((s) => s.selected);
  const asked = useStore((s) => s.highlight);
  const time = useStore((s) => s.timeCursor);
  const theme = usePalette();
  const usage = useRecallUsage();
  const [layoutTick, setLayoutTick] = useState(0);
  const [framed, setFramed] = useState<number | null>(null);
  const [viewRef, width] = useWidth<HTMLDivElement>();
  const cards = useOverlays(viewRef);
  const cameraRef = useRef<CameraApi | null>(null);
  const onReady = useCallback((api: CameraApi | null) => {
    cameraRef.current = api;
  }, []);

  const mapped = stored.dimension === 'map';
  // The replay is about when, so it is watched in the colors of what the pages are.
  const settings = useMemo(
    () => (time !== null && stored.colorBy !== 'kind' ? { ...stored, colorBy: 'kind' as const } : stored),
    [stored, time],
  );
  const galaxy = settings.dimension === '3d' && settings.look === 'galaxy';
  // The galaxy is drawn on a dark field in both themes, so it and what floats over it take the dark palette.
  const palette = galaxy ? PALETTES.dark : theme;

  const shape = useMap(derived);
  const map = mapped ? shape.map : null;
  const root = derived.model.vault.root;
  const positions = useMemo(() => positionsFor(root), [root]);
  const graph = useMemo(() => {
    if (mapped) return shape.graph;
    const g = buildGraph(derived);
    layoutGraph(g, positions);
    savePositions(root, positions);
    return g;
  }, [derived, positions, root, mapped, shape.graph]);

  const shown = useMemo(() => pagesShown(derived, settings, selected, time, map?.cells), [derived, settings, selected, time, map]);
  const reach = useMemo(() => focusReach(graph, shown, settings, selected, time), [graph, shown, settings, selected, time]);
  const visible = useMemo(() => (reach ? new Set(reach.keys()) : shown), [reach, shown]);
  const highlight = useMemo(() => litPages(asked, derived, visible), [asked, derived, visible]);

  const [seen] = useSeen(root);
  const fresh = useMemo(() => (seen ? changedPages(commitsSince(derived.model.commits, seen), derived.pageById) : null), [seen, derived]);
  const threads = useMemo(() => threadPages(derived.model.hot), [derived]);

  const ctx = useMemo<Omit<StyleContext, 'hovered' | 'near'>>(
    () => ({ derived, settings, selected, highlight, palette, usage, time, visible }),
    [derived, settings, selected, highlight, palette, usage, time, visible],
  );
  const mapCtx = useMemo<MapContext>(
    () => ({ ...ctx, shown, reach, changed: new Set(fresh?.map((p) => p.id)), threads }),
    [ctx, shown, reach, fresh, threads],
  );

  const visibleEdges = useMemo(
    () =>
      graph.filterEdges((_e, attrs, s, t) => {
        if (!visible.has(s) || !visible.has(t)) return false;
        const v = edgeVisibility(attrs, settings, time);
        return v.typed || v.body;
      }).length,
    [graph, visible, settings, time],
  );
  const start = useMemo(() => firstBorn(derived, map?.cells), [derived, map]);

  const relayout = (): void => {
    positions.clear();
    layoutGraph(graph, positions, { fresh: true });
    savePositions(root, positions);
    setLayoutTick((t) => t + 1);
  };
  const redraw = (): void => {
    if (shape.canUndo) undoRedraw();
    else redrawMap();
    // The new shape is there at the next render: frame that one.
    requestAnimationFrame(() => cameraRef.current?.fit());
  };

  const size = width === 0 || width >= COMPACT ? 'wide' : width >= NARROW ? 'compact' : 'narrow';
  const bar = time !== null;
  const insets = useMemo<Insets>(
    () =>
      size === 'wide'
        ? { left: 272, right: 16, top: 52, bottom: bar ? 72 : 52 }
        : { left: 12, right: 12, top: 56, bottom: bar ? (size === 'narrow' ? 100 : 72) : 52 },
    [size, bar],
  );

  return (
    <div ref={viewRef} className={`graph-view ${size}${mapped ? ' on-water' : ''}${galaxy ? ' on-dark' : ''}`}>
      {width > 0 &&
        (settings.dimension === '3d' ? (
          <Suspense fallback={<div className="app-empty">Loading 3D…</div>}>
            <Graph3D
              key={settings.look}
              look={settings.look}
              graph={graph}
              ctx={ctx}
              positions={positions}
              cards={cards}
              onReady={onReady}
            />
          </Suspense>
        ) : map ? (
          <Suspense fallback={<div className="app-empty">Loading the map…</div>}>
            <RegionMap
              key={root}
              graph={graph}
              map={map}
              ctx={mapCtx}
              insets={insets}
              cards={cards}
              compact={size !== 'wide'}
              onReady={onReady}
              onFramed={setFramed}
            />
          </Suspense>
        ) : (
          <Sigma2D
            key={root}
            graph={graph}
            ctx={ctx}
            positions={positions}
            onPositionsChange={() => savePositions(root, positions)}
            layoutTick={layoutTick}
            insets={insets}
            cards={cards}
            onReady={onReady}
          />
        ))}
      <GraphControls
        folded={size !== 'wide'}
        map={map}
        shown={visible.size}
        among={shown.size}
        edges={visibleEdges}
        usage={usage}
        redraw={{ undo: shape.canUndo, worth: shape.worthRedrawing }}
        onFit={() => cameraRef.current?.fit()}
        onZoom={mapped ? (factor) => cameraRef.current?.zoomBy?.(factor) : null}
        onRedraw={mapped ? redraw : relayout}
      />
      <GraphLegend size={size} ctx={ctx} map={map} marks={{ changed: mapped && fresh !== null, threads: mapped && threads.size > 0 }} />
      <GraphStrip
        size={size}
        ctx={ctx}
        map={map}
        framed={map ? framed : null}
        among={shown.size}
        fresh={fresh}
        threads={threads}
        start={start}
        onFit={() => cameraRef.current?.fit()}
      />
      <TimeBar start={start} visibleNodes={visible.size} visibleEdges={visibleEdges} />
    </div>
  );
}
