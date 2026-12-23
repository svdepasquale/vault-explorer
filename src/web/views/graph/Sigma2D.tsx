import { useEffect, useRef, useState } from 'react';
import Sigma from 'sigma';
import { type EdgeLayer, extremityArrow } from 'sigma/rendering';
import type { CameraState, MouseCoords } from 'sigma/types';
import { cameraOf, keepCamera } from '../../app/cameras.ts';
import type { Palette } from '../../app/palette.ts';
import { useStore } from '../../app/store.ts';
import type { EdgeAttrs, NodeAttrs, Positions, VaultGraph } from './build.ts';
import { edgeDisplay, nodeDisplay } from './display.ts';
import { GraphTooltip, type TooltipState } from './GraphTooltip.tsx';
import { type Box, overlaps } from './labels.ts';
import type { Insets } from './RegionMap.tsx';
import { type StyleContext, withHover } from './style.ts';

type VaultSigma = Sigma<NodeAttrs, EdgeAttrs>;

const FONT = 'system-ui, -apple-system, sans-serif';

/**
 * A line as wide as its size, less one device pixel of soft edge. Sigma's own layer softens it by
 * the same amount on every screen, which makes thin lines too heavy or too light.
 */
const lineLayer: EdgeLayer = {
  name: 'line',
  uniforms: [],
  attributes: [],
  glsl: `
uniform float u_pixelRatio;
vec4 layer_line(EdgeContext ctx) {
  if (v_zone < 0.5 || v_zone > 1.5) return v_color; // an arrowhead
  float devicePixel = 2.0 * ctx.aaWidth / u_pixelRatio;
  return vec4(v_color.rgb, v_color.a * smoothstep(0.0, devicePixel, -ctx.sdf));
}`,
};

/** A page's name and node as they stand on screen, or null when it has no name to show. */
function namedNode(sigma: VaultSigma, node: string | null) {
  const data = node === null ? undefined : sigma.getNodeDisplayData(node);
  if (!data?.label) return null;
  const { x, y } = sigma.framedGraphToViewport(data);
  return { x, y, size: sigma.scaleSize(data.size), color: data.color, label: data.label, strong: data.labelVisibility === 'visible' };
}
type NamedNode = NonNullable<ReturnType<typeof namedNode>>;

/** Labels with a halo in the surface color, so edges never run through the text. */
function drawLabel(context: CanvasRenderingContext2D, data: NamedNode, palette: Palette): void {
  const size = 12;
  context.font = `${data.strong ? 600 : 500} ${size}px ${FONT}`;
  const x = data.x + data.size + 4;
  const y = data.y + size / 3;
  context.lineJoin = 'round';
  context.lineWidth = 4;
  context.strokeStyle = palette.surface;
  context.strokeText(data.label, x, y);
  context.fillStyle = data.strong ? palette.ink : palette.ink2;
  context.fillText(data.label, x, y);
}

/** The hovered or selected page: its name in a box, and a ring around its node. */
function drawHover(context: CanvasRenderingContext2D, data: NamedNode, palette: Palette): void {
  const size = 13;
  context.font = `600 ${size}px ${FONT}`;
  const width = context.measureText(data.label).width;
  const x = data.x + data.size + 4;
  const y = data.y - size / 2 - 5;
  context.fillStyle = palette.surface;
  context.strokeStyle = palette.baseline;
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(x - 4, y, width + 12, size + 10, 5);
  context.fill();
  context.stroke();
  context.beginPath();
  context.arc(data.x, data.y, data.size + 2.5, 0, Math.PI * 2);
  context.strokeStyle = palette.ink;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = palette.ink;
  context.fillText(data.label, x + 2, y + size + 1);
  // The node again, over the box and over the names of the pages around it.
  context.beginPath();
  context.arc(data.x, data.y, data.size, 0, Math.PI * 2);
  context.fillStyle = data.color;
  context.fill();
}

/** Whether a name would run under one of the cards over the graph. */
function covered({ x, y, size, label }: NamedNode, cards: Box[]): boolean {
  const box = { x: x + size, y: y - 9, w: 8 + 6.8 * label.length, h: 18 };
  return cards.some((card) => overlaps(box, card));
}

/** Draws the names over the map. Sigma picks which ones fit; this is how they look. */
function drawNames(sigma: VaultSigma, context: CanvasRenderingContext2D, { palette, hovered, selected }: StyleContext, cards: Box[]): void {
  const { canvas } = context;
  const named = (nodes: Set<string | null>) => [...nodes].map((node) => namedNode(sigma, node)).filter((data) => data !== null);
  const labels = named(sigma.getNodeDisplayedLabels()).filter((data) => !covered(data, cards));
  const marked = named(new Set([hovered, selected]));
  if (labels.length + marked.length === 0) {
    // Only once: Chromium can bring an old picture back when a blank canvas is cleared again.
    if (canvas.width > 0) canvas.width = 0;
    return;
  }
  const { width, height } = sigma.getDimensions();
  const ratio = window.devicePixelRatio;
  // This also clears the canvas.
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  context.scale(ratio, ratio);
  for (const data of labels) drawLabel(context, data, palette);
  for (const data of marked) drawHover(context, data, palette);
}

/** The camera that shows some pages in the part of the view the cards leave free; null when none of them is drawn. */
function framing(sigma: VaultSigma, ids: Iterable<string>, { left, right, top, bottom }: Insets, closest: number) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const id of ids) {
    const d = sigma.getNodeDisplayData(id);
    if (!d) continue;
    [minX, minY, maxX, maxY] = [Math.min(minX, d.x), Math.min(minY, d.y), Math.max(maxX, d.x), Math.max(maxY, d.y)];
  }
  if (!Number.isFinite(minX)) return null;
  const { width, height } = sigma.getDimensions();
  const cameraState = { x: 0.5, y: 0.5, ratio: 1, angle: 0 };
  const [a, b] = [0, 100].map((x) => sigma.viewportToFramedGraph({ x, y: 0 }, { cameraState }));
  const unit = ((b?.x ?? 1) - (a?.x ?? 0)) / 100; // graph units in a pixel at ratio 1
  const [w, h] = [Math.max(80, width - left - right - 40), Math.max(80, height - top - bottom - 40)];
  const ratio = Math.min(4, Math.max(closest, (maxX - minX) / (unit * w), (maxY - minY) / (unit * h)));
  // The middle of the free part is off the middle of the view, and the graph's y goes up.
  return {
    x: (minX + maxX) / 2 - ((left - right) / 2) * unit * ratio,
    y: (minY + maxY) / 2 + ((top - bottom) / 2) * unit * ratio,
    ratio,
    angle: 0,
  };
}

/** Fingers still on the screen; none for a mouse. */
const fingers = ({ original }: MouseCoords): number => ('touches' in original ? original.touches.length : 0);

/** How the graph was left: the camera, and the pages it was framed on. */
interface Left {
  camera: CameraState;
  framed: string | null;
}

/** Sigma's double-click window, and how long a single click waits before opening the panel. */
const DOUBLE_CLICK_MS = 300;

export interface Sigma2DProps {
  graph: VaultGraph;
  ctx: Omit<StyleContext, 'hovered' | 'near'>;
  positions: Positions;
  onPositionsChange: () => void;
  layoutTick: number;
  /** The space to keep clear when the graph is framed, and the cards over it. */
  insets: Insets;
  cards: Box[];
  /** Registers camera actions with the parent (fit button). */
  onReady: (api: { fit: () => void } | null) => void;
}

export function Sigma2D({ graph, ctx, positions, onPositionsChange, layoutTick, insets, cards, onReady }: Sigma2DProps) {
  const select = useStore((s) => s.select);
  const updateGraph = useStore((s) => s.updateGraph);
  const containerRef = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<VaultSigma | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const rendered = withHover(graph, ctx, hovered);
  const styleRef = useRef<StyleContext>(rendered);
  styleRef.current = rendered;
  const roomRef = useRef({ insets, cards });
  roomRef.current = { insets, cards };
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { root } = ctx.derived.model.vault;
  const keptRef = useRef(cameraOf<Left>('2d', root));
  const framedRef = useRef(keptRef.current?.framed ?? null);
  /** Where the camera is on its way to, for a view that is left before it gets there. */
  const goalRef = useRef<CameraState | null>(null);
  const drawnTick = useRef(layoutTick);
  const positionsRef = useRef({ positions, onPositionsChange });
  positionsRef.current = { positions, onPositionsChange };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (sigmaRef.current) {
      sigmaRef.current.setGraph(graph);
      return;
    }
    const sigma: VaultSigma = new Sigma<NodeAttrs, EdgeAttrs>(graph, container, {
      // Arrowheads are sized by the line, which display.ts gives sigma at twice its width.
      primitives: { edges: { extremities: [extremityArrow({ lengthRatio: 2.5, widthRatio: 2 })], layers: [lineLayer] } },
      // The reducers say everything; left out, these would be sigma's default styles.
      styles: { nodes: {}, edges: {} },
      nodeReducer: (node, _data, attrs) => nodeDisplay(node, attrs, styleRef.current),
      edgeReducer: (edge, _data, attrs, _state, _graphState, g) => edgeDisplay(attrs, g.source(edge), g.target(edge), styleRef.current),
      settings: {
        allowInvalidContainer: true,
        enableEdgeEvents: true,
        // Twice the width here too: no line is thinner than 1.7 pixels.
        minEdgeThickness: 3.4,
        // The line itself, or on a dense map there is always a link under the pointer.
        edgePickingPadding: 0,
        // In half pixels: without it the rim of a page does not answer the pointer.
        nodePickingPadding: 1,
        enableCameraMouseRotation: false,
        itemSizesReference: 'screen',
        labelDensity: 0.55,
        labelGridCellSize: 110,
        labelRenderedSizeThreshold: 8,
        doubleClickTimeout: DOUBLE_CLICK_MS,
        minCameraRatio: 0.05,
        maxCameraRatio: 4,
        stagePadding: 48,
      },
    });
    sigmaRef.current = sigma;
    const all = () => framing(sigma, styleRef.current.visible, roomRef.current.insets, 0.1);
    onReady({
      fit: () => {
        const camera = all();
        if (camera) void sigma.getCamera().animate(camera, { duration: 350 });
      },
    });
    sigma.getCamera().on('animationStart', ({ to }) => {
      goalRef.current = to;
    });
    sigma.getCamera().on('animationEnd', ({ to }) => {
      if (goalRef.current === to) goalRef.current = null;
    });
    const first = keptRef.current?.camera ?? all();
    if (first) sigma.getCamera().setState(first);

    const names = sigma.createCanvas('names', { afterLayer: 'stage', style: { width: '100%', height: '100%' } }).getContext('2d');
    if (names) sigma.on('afterRender', () => drawNames(sigma, names, styleRef.current, roomRef.current.cards));

    // Drag a node to move it; the new spot is remembered with the layout. A press that moves
    // no further than a few pixels of trackpad jitter is a click, and opens the page panel only
    // once the double-click window has passed: opening it at once narrows the canvas, and the
    // second click of a double-click would miss the node. Sigma's own drag is not used: after
    // setGraph it goes on writing to the first graph. A finger drags like the mouse; a second one
    // makes it a pinch, which zooms the map and leaves the page where it is.
    let press: { node: string; x: number; y: number; moved: boolean } | null = null;
    sigma.on('downNode', ({ node, event }) => {
      // Sigma does not report the release of the other buttons, nor macOS that of a ctrl+click, which opens the menu.
      if (event.original instanceof MouseEvent && (event.original.button !== 0 || event.original.ctrlKey)) return;
      press = { node, x: event.x, y: event.y, moved: false };
      if (!sigma.getCustomBBox()) sigma.setCustomBBox(sigma.getBBox());
    });
    const release = (): void => {
      if (press) positionsRef.current.onPositionsChange();
      press = null;
    };
    sigma.on('moveBody', ({ event, preventSigmaDefault }) => {
      if (fingers(event) > 1) release();
      // A live reload can take the page away while it is held.
      if (press && !sigma.getGraph().hasNode(press.node)) press = null;
      if (!press) return;
      if (Math.hypot(event.x - press.x, event.y - press.y) > 4) press.moved = true;
      const pos = sigma.viewportToGraph(event);
      sigma.getGraph().mergeNodeAttributes(press.node, pos);
      positionsRef.current.positions.set(press.node, pos);
      preventSigmaDefault();
    });
    sigma.on('upNode', ({ node, event }) => {
      if (press?.node === node && !press.moved && fingers(event) === 0) {
        if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
        clickTimerRef.current = setTimeout(() => select(node), DOUBLE_CLICK_MS);
      }
      release();
    });
    sigma.on('upEdge', release);
    sigma.on('upStage', release);

    const place = ({ x, y }: { x: number; y: number }) => ({ x, y, width: container.clientWidth, height: container.clientHeight });
    sigma.on('enterNode', (e) => {
      setHovered(e.node);
      setTooltip({ node: e.node, ...place(e.event) });
    });
    sigma.on('leaveNode', () => {
      setHovered(null);
      setTooltip(null);
    });
    sigma.on('enterEdge', (e) => setTooltip({ edge: e.edge, ...place(e.event) }));
    sigma.on('leaveEdge', () => setTooltip(null));
    sigma.on('doubleClickNode', (e) => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
      e.preventSigmaDefault();
      select(e.node);
      updateGraph({ focusDepth: 1 });
    });
  }, [graph, select, updateGraph, onReady]);

  useEffect(
    () => () => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
      onReady(null);
      const camera = goalRef.current ?? sigmaRef.current?.getCamera().getState();
      goalRef.current = null;
      if (camera) {
        keptRef.current = { camera, framed: framedRef.current };
        keepCamera('2d', root, keptRef.current);
      }
      sigmaRef.current?.kill();
      sigmaRef.current = null;
    },
    [onReady, root],
  );

  // The page panel changes the canvas width without a window resize.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => sigmaRef.current?.refresh());
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reducers read styleRef; ctx, hovered and layoutTick are the refresh triggers
  useEffect(() => {
    sigmaRef.current?.refresh();
  }, [ctx, hovered, layoutTick]);

  useEffect(() => {
    // Only a Redraw asked for while this view is open: one from before is in the kept camera.
    if (layoutTick === drawnTick.current) return;
    drawnTick.current = layoutTick;
    const sigma = sigmaRef.current;
    if (!sigma) return;
    sigma.setCustomBBox(null);
    sigma.refresh();
    const camera = framing(sigma, styleRef.current.visible, roomRef.current.insets, 0.1);
    if (camera) sigma.getCamera().cancelAnimation().setState(camera);
  }, [layoutTick]);

  // Frame the focus neighbourhood or the recall hits; reset once when leaving that mode.
  // Keyed on the framed ids, so display-only setting changes keep the user's zoom.
  const { highlight, selected, visible } = ctx;
  const focusDepth = ctx.settings.focusDepth;
  const framedIds = highlight
    ? Object.keys(highlight.ranks).filter((id) => visible.has(id))
    : focusDepth > 0 && selected && visible.has(selected)
      ? [...visible]
      : null;
  const framedKey = framedIds ? [...framedIds].sort().join('\n') : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: framedIds comes from the render that changed framedKey, the real trigger
  useEffect(() => {
    const sigma = sigmaRef.current;
    if (!sigma) return;
    if (framedKey === framedRef.current) return;
    framedRef.current = framedKey;
    const camera = framing(sigma, framedIds ?? visible, roomRef.current.insets, framedIds ? 0.12 : 0.1);
    if (camera) void sigma.getCamera().animate(camera, { duration: 400 });
    // framedIds is read from the render that changed framedKey.
  }, [framedKey]);

  // A page selected elsewhere (search, panel links) is brought into view if it is off-screen.
  useEffect(() => {
    const sigma = sigmaRef.current;
    if (!sigma || !selected || highlight || focusDepth > 0) return;
    const d = sigma.getNodeDisplayData(selected);
    if (!d) return;
    const vp = sigma.framedGraphToViewport(d);
    const { width, height } = sigma.getDimensions();
    const margin = 60;
    if (vp.x < margin || vp.y < margin || vp.x > width - margin || vp.y > height - margin) {
      const camera = sigma.getCamera();
      void camera.animate({ x: d.x, y: d.y, ratio: Math.min(camera.getState().ratio, 0.8) }, { duration: 400 });
    }
  }, [selected, highlight, focusDepth]);

  return (
    <>
      <div ref={containerRef} className="graph-canvas" />
      {tooltip && <GraphTooltip tooltip={tooltip} derived={ctx.derived} graph={graph} />}
    </>
  );
}
