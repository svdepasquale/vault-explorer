import { type ReactNode, useState } from 'react';
import { KIND_DESCRIPTIONS, KIND_LABELS, PAGE_KINDS, type PageKind } from '../../../shared/model.ts';
import { formatDate } from '../../app/format.ts';
import { isScale, levelOf, SCALE_LEVELS } from '../../app/scales.ts';
import { hiddenOnGraph, useStore } from '../../app/store.ts';
import { BookmarkIcon, RingIcon } from './GraphStrip.tsx';
import { MapGuide } from './MapGuide.tsx';
import { OVER_GRAPH } from './overlays.ts';
import type { RegionMap } from './regions.ts';
import { matchesEmphasis, type StyleContext } from './style.ts';

export interface GraphLegendProps {
  size: 'wide' | 'compact' | 'narrow';
  ctx: Omit<StyleContext, 'hovered' | 'near'>;
  map: RegionMap | null;
  /** Which of the map's marks are in use. */
  marks: { changed: boolean; threads: boolean };
}

/** What the colors mean now, with the pages of each on the graph; the kinds are switches too. */
export function GraphLegend({ size, ctx, map, marks }: GraphLegendProps) {
  const status = useStore((s) => s.status);
  const updateGraph = useStore((s) => s.updateGraph);
  const [byHand, setByHand] = useState(false);
  const [guide, setGuide] = useState(false);
  const { derived, settings, palette, usage, visible, time } = ctx;
  const { colorBy, emphasis, hiddenKinds } = settings;
  const galaxy = settings.dimension === '3d' && settings.look === 'galaxy';
  const pages = derived.model.pages.filter((p) => visible.has(p.id));
  const open = size === 'wide' || byHand;

  let rows: { key: string; swatch: ReactNode; label: string; count: number | null; kind?: PageKind }[];
  if (isScale(colorBy)) {
    const counts = [0, 0, 0, 0];
    let unknown = 0;
    for (const p of pages) {
      const level = levelOf(colorBy, p, derived, usage);
      if (level === null) unknown++;
      else counts[level] = (counts[level] ?? 0) + 1;
    }
    rows = SCALE_LEVELS[colorBy].map((label, i) => ({
      key: label,
      swatch: <Swatch dot={palette.levels[i]?.dot} fill={map ? palette.levels[i]?.fill : undefined} />,
      label,
      count: counts[i] ?? 0,
    }));
    rows.reverse();
    if (unknown > 0) rows.push({ key: 'unknown', swatch: <Swatch dot={palette.ink3} />, label: 'No known date', count: unknown });
  } else if (colorBy === 'emphasis' && emphasis.value) {
    const matching = pages.filter((p) => matchesEmphasis(p, settings)).length;
    rows = [
      { key: 'match', swatch: <Swatch dot={palette.accent} />, label: `${emphasis.field}: ${emphasis.value}`, count: matching },
      { key: 'other', swatch: <Swatch dot={palette.dim} />, label: 'Other pages', count: pages.length - matching },
    ];
  } else {
    // A kind switched off keeps its row, to be switched on again, with the pages it would bring back.
    rows = PAGE_KINDS.flatMap((kind) => {
      const off = hiddenKinds.includes(kind);
      const count = off
        ? derived.model.pages.filter(
            (p) => p.kind === kind && (!map || map.cells.has(p.id)) && !hiddenOnGraph(p, { ...settings, hiddenKinds: [] }),
          ).length
        : pages.filter((p) => p.kind === kind).length;
      const exists = derived.model.pages.some((p) => p.kind === kind && (!map || map.cells.has(p.id)));
      return exists ? [{ key: kind, swatch: <Swatch dot={palette.kind[kind]} />, label: KIND_LABELS[kind], count, kind }] : [];
    });
  }

  const toggleKind = (kind: PageKind): void =>
    updateGraph({ hiddenKinds: hiddenKinds.includes(kind) ? hiddenKinds.filter((k) => k !== kind) : [...hiddenKinds, kind] });

  if (guide && map) {
    return (
      <div className="graph-legend graph-guide card" {...OVER_GRAPH}>
        <MapGuide map={map} derived={derived} onClose={() => setGuide(false)} />
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" className="graph-legend graph-legend-folded btn btn-over" onClick={() => setByHand(true)} {...OVER_GRAPH}>
        {size === 'narrow'
          ? 'Legend'
          : rows.map(({ key, swatch, label, count }) => (
              <span key={key} className="legend-short" title={label}>
                {swatch}
                {count}
              </span>
            ))}
      </button>
    );
  }
  return (
    <div className="graph-legend card" role="group" aria-label="Legend" {...OVER_GRAPH}>
      {size !== 'wide' && (
        <button type="button" className="btn-link graph-legend-hide" onClick={() => setByHand(false)}>
          Hide
        </button>
      )}
      {colorBy === 'recalled' && (
        <p className="legend-note">
          Automatic recall · {status?.platform === 'darwin' ? 'This Mac' : 'This machine'}
          {usage?.since ? ` · since ${formatDate(usage.since)}` : ''}
        </p>
      )}
      {colorBy === 'activity' && <p className="legend-note">Last 30 days</p>}
      <ul className="legend-list">
        {rows.map(({ key, swatch, label, count, kind }) => {
          const off = kind !== undefined && hiddenKinds.includes(kind);
          const inner = (
            <>
              {swatch}
              <span className="legend-label">{label}</span>
              <span className="legend-count">{count}</span>
            </>
          );
          return (
            <li key={key}>
              {kind ? (
                <button
                  type="button"
                  className={`legend-row legend-toggle${off ? ' off' : ''}`}
                  aria-pressed={!off}
                  title={`${KIND_DESCRIPTIONS[kind]}: click to ${off ? 'show' : 'hide'}`}
                  onClick={() => toggleKind(kind)}
                >
                  {inner}
                </button>
              ) : (
                <span className="legend-row">{inner}</span>
              )}
            </li>
          );
        })}
      </ul>
      {!map && (
        <ul className="legend-list legend-more">
          <li className="legend-row">
            <svg width="26" height="10" aria-hidden="true">
              {galaxy ? (
                // The galaxy draws relations as brighter filaments, without arrowheads.
                <line x1="1" y1="5" x2="25" y2="5" stroke={palette.typedEdge} strokeWidth="2" />
              ) : (
                <>
                  <line x1="1" y1="5" x2="19" y2="5" stroke={palette.typedEdge} strokeWidth="2" />
                  <path d="M18 1 L25 5 L18 9 Z" fill={palette.typedEdge} />
                </>
              )}
            </svg>
            <span className="legend-label">Typed relation</span>
          </li>
          <li className="legend-row">
            <svg width="26" height="10" aria-hidden="true">
              <line x1="1" y1="5" x2="25" y2="5" stroke={palette.bodyEdge} strokeWidth="1.5" />
            </svg>
            <span className="legend-label">Body link</span>
          </li>
          {settings.showAsymmetric && (
            <li className="legend-row">
              <svg width="26" height="10" aria-hidden="true">
                <line x1="1" y1="5" x2="25" y2="5" stroke={palette.status.warning} strokeWidth="2" />
              </svg>
              <span className="legend-label">One-sided relation</span>
            </li>
          )}
        </ul>
      )}
      {map && (
        <ul className="legend-list legend-more">
          {marks.changed && time === null && (
            <li className="legend-row">
              <RingIcon />
              <span className="legend-label">Changed since last visit</span>
            </li>
          )}
          {time !== null && (
            <li className="legend-row">
              <RingIcon />
              <span className="legend-label">Created in the last 7 days</span>
            </li>
          )}
          {marks.threads && time === null && (
            <li className="legend-row">
              <BookmarkIcon />
              <span className="legend-label">Open thread</span>
            </li>
          )}
          <li>
            <button type="button" className="legend-row legend-toggle" onClick={() => setGuide(true)}>
              <span className="legend-label">How to read the map</span>
              <span className="legend-info" aria-hidden="true">
                i
              </span>
            </button>
          </li>
        </ul>
      )}
      {!map && <p className="legend-note">The larger a dot, the more pages link to it.</p>}
    </div>
  );
}

/** A color as the graph shows it: a dot, on the map with the cell around it when that has a color of its own. */
function Swatch({ dot, fill }: { dot: string | undefined; fill?: string | undefined }) {
  if (!fill) return <span className="legend-swatch" style={{ background: dot }} />;
  return (
    <span className="legend-cell" style={{ background: fill }}>
      <span style={{ background: dot }} />
    </span>
  );
}
