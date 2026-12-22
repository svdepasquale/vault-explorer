import { interpolateRgb, line, select as d3select, zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3';
import { type CSSProperties, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import { daysAgo, plural, shortLabel } from '../../app/format.ts';
import { useStore } from '../../app/store.ts';
import type { VaultGraph } from './build.ts';
import { GraphTooltip, type TooltipState } from './GraphTooltip.tsx';
import {
  borders,
  type Cell,
  centerOf,
  nameFits,
  outlineOf,
  placeNames,
  type Point,
  type RegionMap as Regions,
  representatives,
} from './regions.ts';
import { edgeVisibility, focusOf, nodeLook, type StyleContext, withHover } from './style.ts';

/** Up to this scale the map names its regions, beyond it the pages. */
const REGION_SCALE = 2.1;
/** Room inside a cell, in screen pixels, from which it also carries the page's description. */
const TEXT_ROOM = 170;
/** The controls and the legend cover this much of the left side. */
const PANEL = 272;

const outline = line<Point>();

interface Size {
  width: number;
  height: number;
}

export interface RegionMapProps {
  graph: VaultGraph;
  map: Regions;
  ctx: Omit<StyleContext, 'hovered' | 'near'>;
  onReady: (api: { fit: () => void } | null) => void;
}

/** The transform that shows `box`, clear of the panels when there is room beside them. */
function fitting([minX, minY, maxX, maxY]: Regions['bounds'], { width, height }: Size): ZoomTransform {
  const left = width > 3 * PANEL ? PANEL : 0;
  const k = Math.min((width - left) / (maxX - minX + 40), (height - 60) / (maxY - minY + 40), 6);
  return zoomIdentity.translate(left + (width - left) / 2 - (k * (minX + maxX)) / 2, height / 2 - (k * (minY + maxY)) / 2).scale(k);
}

export default function RegionMap({ graph, map, ctx, onReady }: RegionMapProps) {
  const select = useStore((s) => s.select);
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<ZoomTransform | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [region, setRegion] = useState<number | null>(null);
  const style = useMemo(() => withHover(graph, ctx, hovered), [graph, ctx, hovered]);
  const { palette, visible, derived, selected } = style;

  useEffect(() => {
    const box = boxRef.current;
    const svg = svgRef.current;
    if (!box || !svg) return;
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.3, 14])
      .on('zoom', (e: { transform: ZoomTransform }) => setView(e.transform));
    zoomRef.current = behavior;
    d3select(svg).call(behavior).on('dblclick.zoom', null);
    const observer = new ResizeObserver(() => setSize({ width: box.clientWidth, height: box.clientHeight }));
    observer.observe(box);
    return () => {
      observer.disconnect();
      d3select(svg).on('.zoom', null);
    };
  }, []);

  const show = (box: Regions['bounds'], animate = true): void => {
    const svg = svgRef.current;
    const behavior = zoomRef.current;
    if (!svg || !behavior || !size) return;
    const still = !animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = fitting(box, size);
    if (still) d3select(svg).call(behavior.transform, target);
    else d3select(svg).transition().duration(450).call(behavior.transform, target);
  };
  const showRef = useRef(show);
  showRef.current = show;

  useEffect(() => {
    onReady({ fit: () => showRef.current(map.bounds) });
    return () => onReady(null);
  }, [onReady, map]);

  // The first frame, once the size is known; a live reload or the page panel leaves the view alone.
  useEffect(() => {
    if (size && !view) showRef.current(map.bounds, false);
  }, [size, view, map]);

  // A page selected elsewhere (search, panel links) is brought into view if it is off-screen:
  // once, or every live reload would take the view back to it.
  const broughtRef = useRef<string | null>(null);
  const viewRef = useRef({ view, size });
  viewRef.current = { view, size };
  useEffect(() => {
    if (broughtRef.current === selected) return;
    broughtRef.current = selected;
    const cell = selected === null ? undefined : map.cells.get(selected);
    const now = viewRef.current;
    if (!cell || !now.view || !now.size || !svgRef.current) return;
    const [x, y] = now.view.apply(cell.center);
    if (x > 40 && y > 40 && x < now.size.width - 40 && y < now.size.height - 40) return;
    zoomRef.current?.translateTo(d3select(svgRef.current), ...cell.center);
  }, [selected, map]);

  const shown = useMemo(() => [...map.cells.values()].filter((c) => visible.has(c.page)), [map, visible]);
  const looks = useMemo(
    () =>
      new Map(
        shown.flatMap((c) => {
          const page = derived.pageById.get(c.page);
          return page ? [[c.page, nodeLook(page, style)] as const] : [];
        }),
      ),
    [shown, derived, style],
  );
  const coast = useMemo(
    () =>
      borders(map, (id) => (visible.has(id) ? (map.cells.get(id)?.region ?? null) : null))
        .map((points) => outline(points))
        .join(''),
    [map, visible],
  );

  // Zooming moves the group and re-renders the names; the land is drawn again only when it changes.
  const land = useMemo(() => {
    const focus = focusOf(style);
    const from = focus === null ? undefined : map.cells.get(focus);
    const chosen = selected === null ? undefined : map.cells.get(selected);
    const links = !from
      ? []
      : graph.filterEdges(focus, (_e, attrs, s, t) => {
          const v = edgeVisibility(attrs, style.settings, style.time);
          return (v.typed || v.body) && visible.has(s) && visible.has(t);
        });
    return (
      <>
        {shown.map((c) => {
          const look = looks.get(c.page);
          if (!look) return null;
          const fill = interpolateRgb(palette.surface, look.color)(look.dimmed ? 0.45 : 0.3);
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: a picture for the pointer; the keyboard has the search box
            <g
              key={c.page}
              className="map-cell"
              onClick={() => select(c.page)}
              onMouseEnter={(e) => {
                setHovered(c.page);
                setTooltip({ node: c.page, ...place(e, boxRef.current) });
              }}
              onMouseLeave={() => {
                setHovered(null);
                setTooltip(null);
              }}
            >
              <path
                d={`${outline(outlineOf(c))}Z`}
                fill={fill}
                stroke={palette.surface}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={c.center[0]} cy={c.center[1]} r={dotRadius(graph, c, look.sizeBoost)} fill={look.color} />
            </g>
          );
        })}
        <g className="map-lines">
          <path d={coast} stroke={palette.ink2} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {links.map((key) => {
            const other = map.cells.get(graph.opposite(focus ?? '', key));
            if (!from || !other) return null;
            const typed = edgeVisibility(graph.getEdgeAttributes(key), style.settings, style.time).typed;
            return (
              <path
                key={key}
                d={arc(from.center, other.center)}
                stroke={typed ? palette.ink2 : palette.ink3}
                strokeWidth={typed ? 1.75 : 1}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {region !== null &&
            map.regions[region]?.ties.map((t) => {
              const [a, b] = [region, t.region].map((id) => (map.regions[id]?.pages ?? []).filter((p) => visible.has(p)));
              if (!a?.length || !b?.length) return null;
              return (
                <path
                  key={t.region}
                  d={arc(centerOf(map, a), centerOf(map, b))}
                  stroke={palette.ink2}
                  strokeWidth={1 + Math.log2(t.links)}
                  strokeOpacity={0.7}
                  strokeDasharray="2 6"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          {chosen && visible.has(chosen.page) && (
            <path d={`${outline(outlineOf(chosen))}Z`} stroke={palette.ink} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          )}
        </g>
      </>
    );
  }, [style, map, graph, shown, looks, coast, palette, visible, region, selected, select]);

  // A cell with its description in it needs no tooltip to repeat it.
  const told = (map.cells.get(hovered ?? '')?.room ?? 0) * (view?.k ?? 1) >= TEXT_ROOM;
  const hoveredRegion = region === null ? undefined : map.regions[region];
  return (
    <div ref={boxRef} className="graph-canvas region-map">
      <svg
        ref={svgRef}
        className={view && view.k > REGION_SCALE ? 'named' : undefined}
        width="100%"
        height="100%"
        role="img"
        aria-label="Map of the vault: pages grouped by their links"
      >
        {/* Past the scale where names appear, the dots keep their size on screen and leave room for the text. */}
        <g transform={view?.toString()} style={{ '--dot': Math.min(1, REGION_SCALE / (view?.k ?? 1)) } as CSSProperties}>
          {view && land}
        </g>
      </svg>
      {view && size && (
        <div className="map-names">
          {pageNames(shown, view, size, style).map(({ cell, x, y, room, inside }) => {
            const page = derived.pageById.get(cell.page);
            const look = looks.get(cell.page);
            if (!page || !look) return null;
            return (
              <div
                key={cell.page}
                className={`map-page${look.dimmed ? ' dimmed' : ''}${inside ? '' : ' over'}`}
                style={{ left: x, top: y + (inside ? 0 : 6), width: inside ? room : undefined }}
              >
                <strong>
                  {look.labelPrefix}
                  {shortLabel(cell.page)}
                </strong>
                {room >= TEXT_ROOM && (
                  <>
                    <span className="map-page-text">{page.description}</span>
                    <span className="map-page-age">updated {daysAgo(derived.ageDays(page))}</span>
                  </>
                )}
              </div>
            );
          })}
          {map.regions.map((r) => {
            const pages = r.pages.filter((id) => visible.has(id));
            const [x, y] = view.apply(centerOf(map, pages));
            // Up close the pages speak for themselves.
            if (pages.length === 0 || view.k > REGION_SCALE) return null;
            return (
              <button
                key={r.id}
                type="button"
                className={`map-region${focusOf(style) || style.highlight ? ' quiet' : ''}`}
                style={{ left: x, top: y, maxWidth: Math.max(120, view.k * 58 * Math.sqrt(r.pages.length)) }}
                title="Zoom to this region"
                onClick={() => {
                  setRegion(null);
                  show(boundsOfPages(map, r.pages));
                }}
                onMouseEnter={() => setRegion(r.id)}
                onMouseLeave={() => setRegion(null)}
              >
                <strong>{r.name}</strong>
                <span>{plural(pages.length, 'page')}</span>
              </button>
            );
          })}
        </div>
      )}
      {hoveredRegion && size && (
        <div className="graph-tooltip map-region-card">
          <div className="graph-tooltip-kicker">Why these pages sit together</div>
          <div className="graph-tooltip-title">
            {plural(hoveredRegion.links, 'link')} among its {plural(hoveredRegion.pages.length, 'page')}
          </div>
          <div className="graph-tooltip-desc">Most connected: {representatives(hoveredRegion, 5).map(shortLabel).join(', ')}</div>
          <div className="graph-tooltip-meta">
            {hoveredRegion.ties.length === 0
              ? 'No links to the other regions'
              : `Closest regions: ${hoveredRegion.ties
                  .slice(0, 3)
                  .map((t) => `${map.regions[t.region]?.name} (${plural(t.links, 'link')})`)
                  .join(', ')}`}
          </div>
        </div>
      )}
      {tooltip && region === null && !told && <GraphTooltip tooltip={tooltip} derived={derived} graph={graph} />}
    </div>
  );
}

/** Where the pointer is in the view, and the size of the view. */
function place(e: MouseEvent, view: HTMLElement | null): Omit<TooltipState, 'node' | 'edge'> {
  const box = view?.getBoundingClientRect();
  return { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0), width: box?.width ?? 0, height: box?.height ?? 0 };
}

const dotRadius = (graph: VaultGraph, { page }: Cell, boost: number): number =>
  Math.min(13, 0.6 * (graph.getNodeAttribute(page, 'size') + boost));

/** A line bent to one side, so that it does not run through the names in between. */
function arc([ax, ay]: Point, [bx, by]: Point): string {
  return `M${ax},${ay}Q${(ax + bx) / 2 - (by - ay) * 0.15},${(ay + by) / 2 + (bx - ax) * 0.15} ${bx},${by}`;
}

function boundsOfPages(map: Regions, pages: string[]): Regions['bounds'] {
  const ring = pages.flatMap((id) => {
    const cell = map.cells.get(id);
    return cell ? outlineOf(cell) : [];
  });
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The page names on screen: inside the cells with room for them, over the map for the pages that stand out. */
function pageNames(cells: Cell[], view: ZoomTransform, size: Size, style: StyleContext) {
  const placed = cells.flatMap((cell) => {
    const [x, y] = view.apply(cell.center);
    const room = cell.room * view.k;
    if (x < -room || y < -room || x > size.width + room || y > size.height + room) return [];
    const page = style.derived.pageById.get(cell.page);
    const forced = page !== undefined && nodeLook(page, style).forceLabel;
    const inside = view.k > REGION_SCALE && nameFits(shortLabel(cell.page), room);
    return inside || forced ? [{ cell, x, y, room, inside }] : [];
  });
  const over = placed.filter((n) => !n.inside);
  // The page under the pointer first, then the recall hits by rank.
  const order = (id: string): number => (id === style.hovered || id === style.selected ? 0 : (style.highlight?.ranks[id] ?? 1));
  over.sort((a, b) => order(a.cell.page) - order(b.cell.page));
  const fits = placeNames(over.map((n) => ({ x: n.x, y: n.y, text: shortLabel(n.cell.page) })));
  return [...placed.filter((n) => n.inside), ...over.filter((_n, i) => fits[i])];
}
