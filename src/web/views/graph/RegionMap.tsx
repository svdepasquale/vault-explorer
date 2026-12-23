import { easeCubicOut, line, select as d3select, zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3';
import { memo, type PointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KIND_LABELS } from '../../../shared/model.ts';
import { cameraOf, keepCamera } from '../../app/cameras.ts';
import { shortLabel } from '../../app/format.ts';
import type { Palette } from '../../app/palette.ts';
import { useStore } from '../../app/store.ts';
import type { VaultGraph } from './build.ts';
import { type Box, GAP, grown, measureText } from './labels.ts';
import { BLOCK, bornLately, mapLabels, type NameOnMap, pageNotes, type Preview, threadNote } from './map-labels.ts';
import {
  bookmarkBox,
  bookmarkSmall,
  cellColors,
  type Level,
  levelAt,
  linksOf,
  type MapContext,
  MAX_SCALE,
  type PageLinkOnMap,
  plainText,
  regionWith,
  strength,
} from './map-look.ts';
import { type Bounds, borders, outlineOf, type Point, type RegionMap as Regions } from './regions.ts';
import { rankPrefix } from './style.ts';

const outline = line<Point>();
const closed = (points: Point[]): string => `${outline(points)}Z`;
/** Time under the pointer before a page shows its neighbours and its preview. */
const DWELL_MS = 220;
/** A hand resting on the mouse is not pointing at what happens to pass under it. */
const REAL_MOVE = 4;
const MIN_SCALE = 0.4;
/** Closest view of a few pages: near enough to read their names, with something around them. */
const FRAME_SCALE = 4;

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface CameraApi {
  fit: () => void;
  zoomBy?: (factor: number) => void;
}

export interface RegionMapProps {
  graph: VaultGraph;
  map: Regions;
  ctx: MapContext;
  /** The space to keep clear when something is framed, and the cards over the map. */
  insets: Insets;
  cards: Box[];
  compact: boolean;
  onReady: (api: CameraApi | null) => void;
  /** The region in the middle of a close view, by its number; null over the whole map. */
  onFramed: (region: number | null) => void;
}

interface Size {
  width: number;
  height: number;
}

/** The transform that shows `box` in the free part of the view. */
function fitting(
  [minX, minY, maxX, maxY]: Bounds,
  { width, height }: Size,
  { left, right, top, bottom }: Insets,
  most: number,
): ZoomTransform {
  const [w, h] = [Math.max(80, width - left - right), Math.max(80, height - top - bottom)];
  const k = Math.min(w / (maxX - minX), h / (maxY - minY), most);
  return zoomIdentity.translate(left + w / 2 - (k * (minX + maxX)) / 2, top + h / 2 - (k * (minY + maxY)) / 2).scale(k);
}

function boundsOfPages(map: Regions, pages: Iterable<string>): Bounds | null {
  const ring = [...pages].flatMap((id) => {
    const cell = map.cells.get(id);
    return cell ? outlineOf(cell) : [];
  });
  if (ring.length === 0) return null;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** What the camera keeps in view when the space around it changes; null once the user has moved it. */
type Aim = { pages: string[] | null } | null;

const EVERYWHERE: Exclude<Aim, null> = { pages: null };

/** How the map is seen: framed on something, or as the user moved it. */
interface Seen {
  view: ZoomTransform;
  aim: Aim;
}

/** How the map was left, and what it showed then: only another focus, region or replay moves it. */
interface Left {
  seen: Seen;
  /** The view that leaving the focus gives back. */
  before: Seen | null;
  /** The view of the region that a page was opened from. */
  region: RegionSeen | null;
  reached: string | null;
  regionKey: string | null;
  replaying: boolean;
}

interface RegionSeen {
  key: string;
  seen: Seen;
}
const NOWHERE = new Set<string>();

export default function RegionMap({ graph, map, ctx, insets, cards, compact, onReady, onFramed }: RegionMapProps) {
  const select = useStore((s) => s.select);
  const openRegion = useStore((s) => s.openRegion);
  const closePanel = useStore((s) => s.closePanel);
  const place = useStore((s) => s.region);
  const threadMarks = useStore((s) => s.threadMarks);
  const { derived, palette, shown, visible, highlight, reach, time, settings } = ctx;
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<ZoomTransform | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [dwelled, setDwelled] = useState<string | null>(null);

  const selected = ctx.selected !== null && map.cells.has(ctx.selected) && shown.has(ctx.selected) ? ctx.selected : null;
  const region = ctx.selected === null ? regionWith(map, place?.hub ?? null) : null;
  const tied = region ? regionWith(map, place?.tie ?? null) : null;
  const regions = useMemo(() => (region && tied ? new Set([region.id, tied.id]) : null), [region, tied]);

  // ── pointer ──────────────────────────────────────────────────────────────
  // Only a pointer that moved points at something: not one the map, the camera or the panel slid under.
  const restRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const leave = useCallback((): void => {
    setHovered(null);
    setDwelled(null);
  }, []);
  const still = useCallback((): void => {
    movedRef.current = false;
    restRef.current = null;
    leave();
  }, [leave]);
  const onPointerMove = (e: PointerEvent): void => {
    if (e.buttons !== 0) return;
    restRef.current ??= { x: e.clientX, y: e.clientY };
    if (!movedRef.current && Math.hypot(e.clientX - restRef.current.x, e.clientY - restRef.current.y) < REAL_MOVE) return;
    movedRef.current = true;
    const page = (e.target as Element).closest('[data-page]')?.getAttribute('data-page') ?? null;
    if (page === hovered) return;
    setHovered(page);
    setDwelled(null);
  };
  useEffect(() => {
    if (hovered === null) return;
    const timer = setTimeout(() => setDwelled(hovered), DWELL_MS);
    return () => clearTimeout(timer);
  }, [hovered]);
  // Escape first takes the preview away, before what App.tsx closes with it.
  useEffect(() => {
    if (dwelled === null) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      still();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dwelled, still]);

  // ── camera ───────────────────────────────────────────────────────────────
  const { root } = derived.model.vault;
  const [kept] = useState(() => cameraOf<Left>('map', root));
  const aimRef = useRef<Aim>(kept ? kept.seen.aim : EVERYWHERE);
  const [aim, setAim] = useState<Aim>(aimRef.current);
  const aimAt = useCallback((next: Aim): void => {
    aimRef.current = next;
    setAim(next);
  }, []);
  const now = useRef({ view, size, insets, map, selected });
  now.current = { view, size, insets, map, selected };
  /** Where the camera is on its way to: whatever asks for the view meanwhile means that one. */
  const goalRef = useRef<ZoomTransform | null>(null);
  const viewNow = useCallback((): ZoomTransform | null => goalRef.current ?? now.current.view, []);

  useEffect(() => {
    const box = boxRef.current;
    const svg = svgRef.current;
    if (!box || !svg) return;
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([MIN_SCALE, MAX_SCALE])
      .on('zoom', (e: { transform: ZoomTransform; sourceEvent: Event | null }) => {
        setView(e.transform);
        if (e.sourceEvent) {
          goalRef.current = null;
          aimAt(null);
        }
        still();
      });
    zoomRef.current = behavior;
    d3select(svg).call(behavior).on('dblclick.zoom', null);
    // Measured at once: the observer waits for a frame, and a window that draws none would keep the map empty.
    const measure = (): void => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // The names of the regions lie over the map and take the pointer for their click: the wheel, or
    // a drag, that starts on one is meant for the map.
    const passOn = (e: MouseEvent): void => {
      if (svg.contains(e.target as Node)) return;
      const copy = e instanceof WheelEvent ? new WheelEvent(e.type, e) : new MouseEvent(e.type, e);
      if (!svg.dispatchEvent(copy)) e.preventDefault();
    };
    box.addEventListener('wheel', passOn, { passive: false });
    box.addEventListener('mousedown', passOn);
    return () => {
      observer.disconnect();
      box.removeEventListener('wheel', passOn);
      box.removeEventListener('mousedown', passOn);
      d3select(svg).on('.zoom', null);
    };
  }, [still, aimAt]);

  const moveTo = useCallback(
    (target: ZoomTransform, animate = true, duration = 320): void => {
      const svg = svgRef.current;
      const behavior = zoomRef.current;
      if (!svg || !behavior) return;
      still();
      goalRef.current = target;
      if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        d3select(svg).interrupt().call(behavior.transform, target);
        goalRef.current = null;
        return;
      }
      const move = d3select(svg).transition().duration(duration).ease(easeCubicOut).call(behavior.transform, target);
      move.on('end', () => {
        if (goalRef.current === target) goalRef.current = null;
      });
      // Stopped by another move, which has its own goal by then, or by a press on the map: the reader wants to be here.
      move.on('interrupt cancel', () => {
        if (goalRef.current !== target) return;
        goalRef.current = null;
        aimAt(null);
      });
    },
    [still, aimAt],
  );
  const frameOf = useCallback((at: Exclude<Aim, null>): ZoomTransform | null => {
    const { size: s, insets: free, map: m } = now.current;
    // Pages that have left the map meanwhile leave the whole of it to look at.
    const bounds = at.pages && boundsOfPages(m, at.pages);
    return s && fitting(bounds ?? m.bounds, s, free, bounds ? FRAME_SCALE : MAX_SCALE);
  }, []);
  const look = useCallback(
    (at: Exclude<Aim, null>, animate = true): void => {
      aimAt(at);
      const target = frameOf(at);
      if (target) moveTo(target, animate);
    },
    [aimAt, frameOf, moveTo],
  );
  const seeAgain = useCallback(
    ({ view: v, aim: at }: Seen): void => {
      if (at) look(at);
      else {
        aimAt(null);
        moveTo(v);
      }
    },
    [aimAt, look, moveTo],
  );

  const reached = useMemo(() => (reach ? [...reach.keys()] : null), [reach]);
  useEffect(() => {
    onReady({
      fit: () => look(reached ? { pages: reached } : EVERYWHERE),
      zoomBy: (factor) => {
        const [from, { size: s }] = [viewNow(), now.current];
        if (!from || !s) return;
        aimAt(null);
        const middle: Point = [s.width / 2, s.height / 2];
        const [x, y] = from.invert(middle);
        const k = Math.max(MIN_SCALE, Math.min(MAX_SCALE, from.k * factor));
        moveTo(zoomIdentity.translate(middle[0] - k * x, middle[1] - k * y).scale(k), true, 200);
      },
    });
    return () => onReady(null);
  }, [onReady, look, moveTo, aimAt, viewNow, reached]);

  // The first frame at once, where the map was left; later the space changes (the panel, the window)
  // and what was framed is framed again. A view the user moved keeps its scale, and slides only to
  // show the selected page; so does a frame that is about other pages.
  const { left, right, top, bottom } = insets;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the insets are read from `now`; here they say when to look again
  useEffect(() => {
    const { view: v, size: s, selected: page } = now.current;
    if (!s) return;
    const at = aimRef.current;
    if (at && (at.pages === null || page === null || at.pages.includes(page))) return look(at, v !== null);
    const from = viewNow() ?? (at ? frameOf(at) : (kept?.seen.view ?? null));
    if (!from) return;
    aimAt(null);
    const cell = page === null ? undefined : now.current.map.cells.get(page);
    const [x, y] = cell ? from.apply(cell.center) : [0, 0];
    const half = cell ? Math.min((cell.room * from.k) / 2 + 24, 180) : 0;
    const [w, h] = [s.width - 12, s.height - bottom];
    const dx = cell ? Math.max(12 + half - x, 0) + Math.min(w - half - x, 0) : 0;
    const dy = cell ? Math.max(top + half - y, 0) + Math.min(h - half - y, 0) : 0;
    if (v === null || dx !== 0 || dy !== 0) moveTo(zoomIdentity.translate(from.x + dx, from.y + dy).scale(from.k), v !== null);
    else still();
  }, [size, left, right, top, bottom, selected, look, frameOf, aimAt, moveTo, still, viewNow]);

  // The focus frames the pages it reaches, and leaving it gives the view back.
  const beforeRef = useRef<Seen | null>(kept?.before ?? null);
  const reachedKey = reached?.join('\n') ?? null;
  const lastReached = useRef(kept?.reached ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reached` comes from the render that changed its key
  useEffect(() => {
    if (reachedKey === lastReached.current) return;
    lastReached.current = reachedKey;
    const v = viewNow();
    if (reached) {
      // Opened on a focus, there was no view before it: leaving it shows the whole map.
      beforeRef.current ??= v ? { view: v, aim: aimRef.current } : (kept?.seen ?? { view: zoomIdentity, aim: EVERYWHERE });
      look({ pages: reached });
      return;
    }
    const before = beforeRef.current;
    beforeRef.current = null;
    if (before) seeAgain(before);
  }, [reachedKey]);

  // A region opened is framed; with a tie open, the two of them. Come back to from one of its
  // pages, it is seen as it was left.
  const hub = region ? (place?.hub ?? null) : null;
  const tie = tied ? (place?.tie ?? null) : null;
  const regionKey = hub === null ? null : `${hub}\n${tie ?? ''}`;
  const lastRegion = useRef(kept?.regionKey ?? null);
  const regionSeen = useRef<RegionSeen | null>(kept?.region ?? null);
  useEffect(() => {
    if (regionKey === lastRegion.current) return;
    lastRegion.current = regionKey;
    if (hub === null) return;
    if (regionSeen.current?.key === regionKey) return seeAgain(regionSeen.current.seen);
    const { map: m } = now.current;
    look({ pages: [hub, tie].flatMap((id) => regionWith(m, id)?.pages ?? []) });
  }, [regionKey, hub, tie, look, seeAgain]);
  useEffect(() => {
    if (place === null) regionSeen.current = null;
    else if (regionKey !== null && view) regionSeen.current = { key: regionKey, seen: { view: viewNow() ?? view, aim: aimRef.current } };
  });

  // The replay is watched whole.
  const replaying = time !== null;
  const wasReplaying = useRef(kept?.replaying ?? false);
  useEffect(() => {
    if (replaying && !wasReplaying.current) look(EVERYWHERE);
    wasReplaying.current = replaying;
  }, [replaying, look]);

  useEffect(
    () => () => {
      const v = viewNow();
      if (!v) return;
      const camera: Left = {
        seen: { view: v, aim: aimRef.current },
        before: beforeRef.current,
        region: regionSeen.current,
        reached: lastReached.current,
        regionKey: lastRegion.current,
        replaying: wasReplaying.current,
      };
      keepCamera('map', root, camera);
    },
    [root, viewNow],
  );

  // ── what is drawn ────────────────────────────────────────────────────────
  const tagged = settings.colorBy === 'emphasis' && settings.emphasis.value !== null;
  const center = selected ?? dwelled;
  const links = useMemo(() => (center === null ? [] : linksOf(center, graph, ctx)), [center, graph, ctx]);
  const near = useMemo(
    () => (center === null || (tagged && !reach) ? NOWHERE : new Set([center, ...links.map((l) => l.other)])),
    [center, links, tagged, reach],
  );
  const strengths = useMemo(
    () =>
      new Map(
        [...map.cells.values()].map((c) => [
          c.page,
          strength(c.page, ctx, { near, dwelling: selected === null, regions, region: c.region }),
        ]),
      ),
    [map, ctx, near, selected, regions],
  );
  const colors = useMemo(
    () =>
      new Map(
        [...map.cells.keys()].flatMap((id) => {
          const page = derived.pageById.get(id);
          return page ? [[id, cellColors(page, ctx)] as const] : [];
        }),
      ),
    [map, derived, ctx],
  );
  const pairs = useMemo(() => {
    if (!region || !tied) return NOWHERE;
    const involved = new Set<string>();
    const theirs = new Set(tied.pages);
    for (const id of region.pages.filter((page) => visible.has(page)))
      for (const { other } of linksOf(id, graph, ctx))
        if (theirs.has(other)) {
          involved.add(id);
          involved.add(other);
        }
    return involved;
  }, [region, tied, graph, ctx, visible]);

  const levelRef = useRef<Level>('vault');
  const whole = useMemo(() => (size ? fitting(map.bounds, size, insets, MAX_SCALE).k : 0), [map, size, insets]);
  const level = levelAt(view?.k ?? 1, levelRef.current, whole);
  useLayoutEffect(() => {
    levelRef.current = level;
  });
  // A region too large to be framed at the scale of its names has them all the same.
  const framed = region && !tied && aim?.pages && level === 'vault' ? region.id : null;

  const marksOf = useCallback(
    (id: string) => ({
      ring: time === null ? ctx.changed.has(id) : bornLately(ctx, id),
      bookmark: time === null && threadMarks && ctx.threads.has(id),
    }),
    [ctx, time, threadMarks],
  );
  const labels = useMemo(() => {
    if (!view || !size) return null;
    return mapLabels({
      map,
      ctx,
      view: { k: view.k, apply: (p) => view.apply(p) },
      level,
      frame: { x: 8, y: 8, w: size.width - 16, h: size.height - 16 },
      cards,
      compact,
      measure: measureText,
      hovered,
      dwelled,
      previewFrame: { x: 12, y: top, w: size.width - 24, h: size.height - top - 12 },
      selected,
      neighbors: links.map((l) => l.other),
      framed,
      regions,
      strengthOf: (id) => strengths.get(id) ?? 0,
      marksOf,
    });
  }, [map, ctx, view, size, top, level, cards, compact, hovered, dwelled, selected, links, framed, regions, strengths, marksOf]);

  // The region a close view is about, for the line that names it over the map.
  const middle =
    view && size && level !== 'vault'
      ? view.invert([left + (size.width - left - right) / 2, top + (size.height - top - bottom) / 2])
      : null;
  const around = middle ? nearestRegion(map, middle) : null;
  useEffect(() => onFramed(around), [around, onFramed]);

  const spotOf = (id: string): Point | null => {
    const cell = map.cells.get(id);
    return labels?.dots.get(id)?.at ?? (cell && view ? view.apply(cell.center) : null);
  };
  const arcs = useMemo((): { from: string; to: string; typed: boolean }[] => {
    if (place?.pair && region) {
      // Under the filters on by now, and at this moment of a replay, there may be nothing between them.
      const [from, to] = place.pair;
      const between = visible.has(from) ? linksOf(from, graph, ctx).find((l) => l.other === to) : undefined;
      return between ? [{ from, to, typed: between.typed }] : [];
    }
    if (highlight) {
      if (!('query' in highlight)) return [];
      const hits = Object.keys(highlight.ranks);
      return hits.flatMap((id, i) =>
        linksOf(id, graph, ctx)
          .filter((l) => hits.indexOf(l.other) > i)
          .map((l) => ({ from: id, to: l.other, typed: l.typed })),
      );
    }
    return center === null ? [] : links.map((l: PageLinkOnMap) => ({ from: center, to: l.other, typed: l.typed }));
  }, [place, region, highlight, graph, ctx, center, links, visible]);

  /** The pages a recall found: the regions without one step back. */
  const hitPages = highlight && 'query' in highlight ? highlight.ranks : null;
  const chosenCell = selected === null ? undefined : map.cells.get(selected);
  const hoveredCell = hovered === null || hovered === selected ? undefined : map.cells.get(hovered);
  const blocks = labels?.blocks ?? [];

  return (
    <div ref={boxRef} className="graph-canvas region-map">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a picture for the pointer; the keyboard has the search box and the panel's lists */}
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        role="img"
        aria-label="Map of the vault: pages grouped by their links"
        onPointerMove={onPointerMove}
        onPointerLeave={leave}
        onClick={(e) => {
          const page = (e.target as Element).closest('[data-page]')?.getAttribute('data-page') ?? null;
          still();
          if (page) select(page);
          else closePanel();
        }}
      >
        {view && (
          <g transform={view.toString()}>
            <Land
              map={map}
              colors={colors}
              strengths={strengths}
              palette={palette}
              born={replaying ? shown : null}
              faded={reach !== null}
            />
            <g className="map-lines">
              {[...pairs].map((id) => {
                const cell = map.cells.get(id);
                return cell && <path key={id} d={closed(outlineOf(cell))} stroke={palette.ink2} strokeWidth={1.25} />;
              })}
              {hoveredCell && <path d={closed(outlineOf(hoveredCell))} stroke={palette.ink} strokeWidth={1.5} />}
              {chosenCell && (
                <>
                  <path d={closed(outlineOf(chosenCell))} stroke={palette.surface} strokeWidth={5} />
                  <path d={closed(outlineOf(chosenCell))} stroke={palette.ink} strokeWidth={2.5} />
                </>
              )}
            </g>
          </g>
        )}
        {size && blocks.length > 0 && (
          // The links pass behind a page that is being read, and stop short of its text.
          <mask id="map-reading" maskUnits="userSpaceOnUse" x={0} y={0} width={size.width} height={size.height}>
            <rect width={size.width} height={size.height} fill="white" />
            {blocks.map(({ page, box }) => {
              const { x, y, w, h } = grown(box, GAP);
              return <rect key={page.id} x={x} y={y} width={w} height={h} rx={6 + GAP} fill="black" />;
            })}
          </mask>
        )}
        {labels && (
          <g className="map-lines" mask={blocks.length > 0 ? 'url(#map-reading)' : undefined}>
            {arcs.map(({ from, to, typed }) => {
              const [a, b] = [spotOf(from), spotOf(to)];
              if (!a || !b) return null;
              const pointed = hovered !== null && hovered !== center && (hovered === to || hovered === from);
              return (
                <path
                  key={`${from} ${to}`}
                  d={arc(a, b)}
                  stroke={pointed ? palette.ink : palette.ink2}
                  strokeWidth={pointed ? 2.5 : typed ? 1.6 : 1}
                  strokeOpacity={pointed ? 1 : typed ? 0.8 : 0.42}
                />
              );
            })}
            {[...labels.titles, ...labels.names].map(
              ({ leader }) => leader && <path key={leader.join()} d={outline(leader) ?? ''} stroke={palette.ink2} />,
            )}
          </g>
        )}
        {labels && (
          <g className="map-dots">
            {[...labels.dots].map(([id, { at, r }]) => {
              const power = strengths.get(id) ?? 0;
              const color = colors.get(id);
              if (!color || power === 0 || !visible.has(id)) return null;
              const { ring, bookmark } = marksOf(id);
              const small = bookmarkSmall((map.cells.get(id)?.room ?? 0) * (view?.k ?? 1));
              return (
                <g key={id} opacity={power} transform={`translate(${at[0]} ${at[1]})`}>
                  <circle r={r} fill={color.dot} />
                  {ring && <ChangedRing r={r} palette={palette} />}
                  {bookmark && <Bookmark r={r} small={small} palette={palette} />}
                </g>
              );
            })}
          </g>
        )}
      </svg>

      {labels && (
        <div className="map-names">
          {labels.titles.map(({ region: r, lines, box }) => (
            <button
              key={r.id}
              type="button"
              className={`map-title${compact ? ' compact' : ''}${hitPages && !r.pages.some((id) => hitPages[id]) ? ' aside' : ''}`}
              style={{ left: box.x, top: box.y, width: box.w }}
              title={`${r.pages.length} pages: open this region`}
              onClick={() => openRegion(r.pages[0] ?? '')}
            >
              {lines.map((text) => (
                <span key={text}>{text}</span>
              ))}
            </button>
          ))}
          {labels.names.map((name) => (
            <PageName
              key={name.page}
              name={name}
              selected={name.page === selected}
              ranked={!!hitPages?.[name.page]?.length}
              faint={(strengths.get(name.page) ?? 1) < 0.5 && name.page !== hovered}
            />
          ))}
          {blocks.map(({ page, box, description, cut }) => (
            <article key={page.id} className="map-block" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
              <div className="map-block-kicker" style={{ height: BLOCK.kicker }}>
                <span className="map-block-dot" style={{ background: colors.get(page.id)?.dot }} />
                {KIND_LABELS[page.kind]}
                {page.status ? ` · ${page.status}` : ''}
              </div>
              <h3 className="map-block-title">
                {highlight && rankPrefix(highlight.ranks[page.id])}
                {page.title}
              </h3>
              {description.length > 0 && (
                <p className="map-block-text">
                  {description.map((text, i) => (
                    <span key={text}>
                      {text}
                      {cut && i === description.length - 1 ? '…' : ''}
                    </span>
                  ))}
                </p>
              )}
              <p className="map-block-notes">{pageNotes(page, ctx)}</p>
              {cut && (
                <button type="button" className="btn-link map-block-more" onClick={() => select(page.id)}>
                  Open details
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {labels?.preview && <MapPreview preview={labels.preview} ctx={ctx} />}
    </div>
  );
}

function nearestRegion(map: Regions, [x, y]: Point): number | null {
  let best: number | null = null;
  let least = Infinity;
  for (const cell of map.cells.values()) {
    const d = Math.hypot(cell.center[0] - x, cell.center[1] - y);
    if (d < least) [best, least] = [cell.region, d];
  }
  return best;
}

/** The cells, the borders and the coast: drawn again when a color or a state changes, not when the view moves. */
const Land = memo(function Land({
  map,
  colors,
  strengths,
  palette,
  born,
  faded,
}: {
  map: Regions;
  colors: ReadonlyMap<string, { fill: string }>;
  strengths: ReadonlyMap<string, number>;
  palette: Palette;
  /** In a replay, the pages there already: the rest of the land is only its coast to come. */
  born: ReadonlySet<string> | null;
  /** A focus: coast and borders step back. */
  faded: boolean;
}) {
  const cells = useMemo(() => [...map.cells.values()].map((c) => ({ id: c.page, d: closed(outlineOf(c)) })), [map]);
  const whole = useMemo(() => pathsOf(borders(map)), [map]);
  const grown = useMemo(() => (born ? pathsOf(borders(map, (id) => born.has(id))) : null), [map, born]);
  return (
    <>
      {cells.map(({ id, d }) => {
        const power = strengths.get(id) ?? 0;
        if (born && !born.has(id)) return null;
        return (
          <g key={id} className={power > 0.1 ? 'map-cell' : undefined} data-page={power > 0.1 ? id : undefined}>
            <path d={d} fill={palette.surface} stroke={palette.surface} />
            <path d={d} fill={colors.get(id)?.fill ?? palette.surface} fillOpacity={power} stroke={palette.surface} />
          </g>
        );
      })}
      <g className="map-lines">
        <path d={(grown ?? whole).inland} stroke={palette.ink2} strokeOpacity={faded ? 0.25 : 0.75} strokeWidth={1.25} />
        <path d={whole.coast} stroke={palette.ink2} strokeOpacity={grown ? 0.25 : faded ? 0.38 : 1} strokeWidth={2} />
        {grown && <path d={grown.coast} stroke={palette.ink2} strokeOpacity={0.75} strokeWidth={1.25} />}
      </g>
    </>
  );
});

const pathsOf = ({ coast, inland }: { coast: Point[][]; inland: Point[][] }) => ({
  coast: coast.map((points) => outline(points)).join(''),
  inland: inland.map((points) => outline(points)).join(''),
});

/** A line bent to one side, so that it does not run through the names in between. */
function arc([ax, ay]: Point, [bx, by]: Point): string {
  return `M${ax},${ay}Q${(ax + bx) / 2 - (by - ay) * 0.15},${(ay + by) / 2 + (bx - ax) * 0.15} ${bx},${by}`;
}

/** Around the dot of a page that changed since the last visit. */
export function ChangedRing({ r, palette }: { r: number; palette: Palette }) {
  return (
    <>
      <circle r={r + 1.25} fill="none" stroke={palette.surface} strokeWidth={2.5} />
      <circle r={r + 2.5} fill="none" stroke={palette.ink} strokeWidth={1.5} />
    </>
  );
}

/** At two o'clock of the dot of a page that an open thread names. */
export function Bookmark({ r, small, palette }: { r: number; small: boolean; palette: Palette }) {
  const { x, y, w, h } = bookmarkBox(r, small);
  return (
    <path
      d={`M${x},${y}h${w}v${h}l${-w / 2},${-h * 0.3}l${-w / 2},${h * 0.3}z`}
      fill={palette.ink}
      stroke={palette.surface}
      strokeWidth={1}
      paintOrder="stroke"
    />
  );
}

function PageName({
  name: { page, layout, box },
  selected,
  ranked,
  faint,
}: {
  name: NameOnMap;
  selected: boolean;
  ranked: boolean;
  faint: boolean;
}) {
  return (
    <div
      className={`map-name${selected ? ' selected' : ''}${ranked ? ' ranked' : ''}${faint ? ' faint' : ''}`}
      style={{ left: box.x + box.w / 2, top: box.y + box.h / 2 }}
      title={shortLabel(page)}
    >
      {layout.lines.map((text) => (
        <span key={text}>{text}</span>
      ))}
      {layout.date && <span className="map-name-date">{layout.date}</span>}
    </div>
  );
}

/** What a page is, beside its cell: shown once the pointer has rested on it. */
function MapPreview({ preview: { page, box, brief }, ctx }: { preview: Preview; ctx: MapContext }) {
  const threads = ctx.time === null ? (ctx.threads.get(page.id) ?? []) : [];
  return (
    <div className="map-preview" style={{ left: box.x, top: box.y, width: box.w }}>
      <div className="map-block-kicker">
        {KIND_LABELS[page.kind]}
        {page.status ? ` · ${page.status}` : ''}
      </div>
      <div className="map-preview-title">{page.title}</div>
      {!brief && page.description && <p className="map-preview-text">{page.description}</p>}
      <p className="map-block-notes">{pageNotes(page, ctx)}</p>
      {!brief && threads[0] && (
        <p className="map-preview-thread">
          <strong>{threadNote(threads.length)}</strong> {plainText(threads[0].text)}
        </p>
      )}
    </div>
  );
}
