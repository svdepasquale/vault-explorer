import { useId, useState } from 'react';
import { isOneSided, PREDICATES, type RecallUsage } from '../../../shared/model.ts';
import { useDerived } from '../../app/derived.ts';
import { formatNumber, plural } from '../../app/format.ts';
import { type ColorMode, type EmphasisField, type GraphSettings, useStore } from '../../app/store.ts';
import { OVER_GRAPH } from './overlays.ts';
import type { RegionMap } from './regions.ts';

const COLOR_MODES: { id: ColorMode; label: string; hint: string }[] = [
  { id: 'kind', label: 'Kind', hint: 'What each page is' },
  { id: 'activity', label: 'Activity', hint: 'Commits in the last 30 days' },
  { id: 'age', label: 'Age', hint: 'Time since the last update' },
  { id: 'recalled', label: 'Recalled', hint: 'Prompts for which the automatic recall pointed to the page' },
  { id: 'emphasis', label: 'Highlight', hint: 'The pages with one tag or status' },
];

const VIEW_MODES: { id: '2d' | 'map' | '3d' | 'galaxy'; label: string; hint: string; patch: Partial<GraphSettings> }[] = [
  { id: 'map', label: 'Map', hint: 'Regions of pages that link to each other; zoom in to read them', patch: { dimension: 'map' } },
  { id: '2d', label: '2D', hint: 'Flat graph (sigma.js)', patch: { dimension: '2d' } },
  { id: '3d', label: '3D', hint: 'Rotatable 3D force graph (three.js)', patch: { dimension: '3d', look: 'classic' } },
  {
    id: 'galaxy',
    label: 'Galaxy',
    hint: 'The 3D graph as glowing stars on a dark field, slowly turning',
    patch: { dimension: '3d', look: 'galaxy' },
  },
];

const HOPS = [
  { depth: 0, label: 'All', hint: 'The whole vault' },
  { depth: 1, label: '1 hop', hint: 'The pages linked to the selected one' },
  { depth: 2, label: '2 hops', hint: 'Pages within two links of the selected one' },
  { depth: 3, label: '3 hops', hint: 'Pages within three links of the selected one' },
];

export interface GraphControlsProps {
  /** In a button until asked for: there is no room beside the graph. */
  folded: boolean;
  map: RegionMap | null;
  shown: number;
  /** Pages before the focus narrows them. */
  among: number;
  edges: number;
  usage: RecallUsage | null;
  redraw: { undo: boolean; worth: boolean };
  onFit: () => void;
  onZoom: ((factor: number) => void) | null;
  onRedraw: () => void;
}

export function GraphControls({ folded, map, shown, among, edges, usage, redraw, onFit, onZoom, onRedraw }: GraphControlsProps) {
  const settings = useStore((s) => s.graph);
  const updateGraph = useStore((s) => s.updateGraph);
  const selected = useStore((s) => s.selected);
  // Open or closed by hand; until then as the room allows.
  const [byHand, setByHand] = useState<{ folded: boolean; open: boolean } | null>(null);
  const open = byHand?.folded === folded ? byHand.open : !folded;
  const toggle = (): void => setByHand({ folded, open: !open });

  const viewMode = settings.dimension !== '3d' ? settings.dimension : settings.look === 'galaxy' ? 'galaxy' : '3d';
  const view = VIEW_MODES.find((m) => m.id === viewMode);
  const replaying = useStore((s) => s.timeCursor !== null);
  // What the view does in a replay (see GraphView).
  const colorBy = replaying ? 'kind' : settings.colorBy;
  const color = COLOR_MODES.find((m) => m.id === colorBy);
  const all = replaying && map ? map.cells.size : among;
  const pages = shown < all ? `${formatNumber(shown)} of ${plural(all, 'page')}` : plural(shown, 'page');
  const focusable = selected !== null && (!map || map.cells.has(selected));

  return (
    <div className="graph-controls">
      {(folded || !open) && (
        <div className="graph-controls-row" {...OVER_GRAPH}>
          <button type="button" className="btn btn-over" onClick={toggle} aria-expanded={open}>
            {view?.label} · {color?.label} <span aria-hidden="true">▾</span>
          </button>
          <button type="button" className="btn btn-over" onClick={onFit}>
            Fit
          </button>
        </div>
      )}
      {open && (
        <div className="card graph-controls-card" {...OVER_GRAPH}>
          <div className="card-header">
            <span className="graph-controls-title">
              {pages}
              {map && shown === all ? ` · ${plural(map.regions.length, 'region')}` : ''}
            </span>
            <button type="button" className="btn-link graph-controls-hide" onClick={toggle} aria-expanded={open}>
              Hide
            </button>
          </div>

          <div className="control-group">
            <span className="control-label">View</span>
            <div className="segmented" role="radiogroup" aria-label="View">
              {VIEW_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={viewMode === m.id}
                  className={viewMode === m.id ? 'active' : ''}
                  title={m.hint}
                  onClick={() => updateGraph(m.patch)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <span className="control-label">Color</span>
            <select
              className="select"
              aria-label="Color by"
              title={replaying ? 'A replay is watched in the colors of the kinds' : color?.hint}
              value={colorBy}
              disabled={replaying}
              onChange={(e) => updateGraph({ colorBy: e.target.value as ColorMode })}
            >
              {COLOR_MODES.filter((m) => m.id !== 'recalled' || usage !== null || settings.colorBy === 'recalled').map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            {colorBy === 'emphasis' && <HighlightPicker />}
          </div>

          {focusable && (
            <div className="control-group">
              <span className="control-label">Focus</span>
              <div className="segmented" role="radiogroup" aria-label="Neighbourhood of the selected page">
                {HOPS.map(({ depth, label, hint }) => (
                  <button
                    key={depth}
                    type="button"
                    role="radio"
                    aria-checked={settings.focusDepth === depth}
                    className={settings.focusDepth === depth ? 'active' : ''}
                    title={hint}
                    onClick={() => updateGraph({ focusDepth: depth })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!map && (
            <div className="control-group">
              <span className="control-label">Labels</span>
              <div className="segmented" role="radiogroup" aria-label="Node labels">
                {(
                  [
                    { id: 'hover', label: 'On hover', hint: 'Names only for the page under the pointer (or selected) and its connections' },
                    { id: 'always', label: 'Always', hint: 'Names on every node there is room for' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={settings.labels === m.id}
                    className={settings.labels === m.id ? 'active' : ''}
                    title={m.hint}
                    onClick={() => updateGraph({ labels: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Connections edges={edges} map={map !== null} />

          <div className="graph-controls-row graph-controls-actions">
            <button type="button" className="btn btn-small" onClick={onFit}>
              Fit
            </button>
            {onZoom && (
              <>
                <button type="button" className="btn btn-small" onClick={() => onZoom(1 / 1.5)} aria-label="Zoom out">
                  −
                </button>
                <button type="button" className="btn btn-small" onClick={() => onZoom(1.5)} aria-label="Zoom in">
                  +
                </button>
              </>
            )}
            {settings.dimension !== '3d' && (
              <button
                type="button"
                className="btn btn-small graph-controls-redraw"
                onClick={onRedraw}
                title={
                  !map
                    ? 'Compute the positions again from nothing'
                    : redraw.undo
                      ? 'Back to the map as it was'
                      : redraw.worth
                        ? 'Regions that link a lot to each other have drifted apart: draw the map again from today’s links'
                        : 'Draw the map again from today’s links: pages and regions will move'
                }
              >
                {map && redraw.undo ? 'Undo redraw' : 'Redraw'}
                {map && redraw.worth && !redraw.undo && <span className="redraw-dot" aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Which links count, folded: they change what a selection shows, not the shape. */
function Connections({ edges, map }: { edges: number; map: boolean }) {
  const derived = useDerived();
  const settings = useStore((s) => s.graph);
  const updateGraph = useStore((s) => s.updateGraph);
  if (!derived) return null;
  const used = new Set(derived.model.relations.map((r) => r.predicate));
  const only = settings.predicate !== null;
  return (
    <details className="fold graph-connections">
      <summary className="fold-head">
        Connections{only || !settings.showBodyLinks || !settings.showRelations ? <span className="count">filtered</span> : null}
      </summary>
      <div className="fold-body control-group">
        <label className="check">
          <input
            type="checkbox"
            checked={settings.showRelations || only}
            disabled={only}
            onChange={(e) => updateGraph({ showRelations: e.target.checked })}
          />
          Typed relations
        </label>
        {/* A predicate says nothing about links in the text: they are out until all predicates are back. */}
        <label className={`check${only ? ' disabled' : ''}`}>
          <input
            type="checkbox"
            checked={settings.showBodyLinks && !only}
            disabled={only}
            onChange={(e) => updateGraph({ showBodyLinks: e.target.checked })}
          />
          Body links
        </label>
        <select
          className="select"
          aria-label="Only this predicate"
          value={settings.predicate ?? ''}
          onChange={(e) => updateGraph({ predicate: e.target.value || null })}
        >
          <option value="">All predicates</option>
          {PREDICATES.filter((p) => used.has(p.name)).map((p) => (
            <option key={p.name} value={p.name}>
              Only “{p.label}”
            </option>
          ))}
        </select>
        {!map && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.showAsymmetric}
                onChange={(e) => updateGraph({ showAsymmetric: e.target.checked })}
              />
              Mark one-sided relations ({derived.model.relations.filter(isOneSided).length})
            </label>
            <label className="check">
              <input type="checkbox" checked={settings.showArchived} onChange={(e) => updateGraph({ showArchived: e.target.checked })} />
              Pages kept out of the index
            </label>
          </>
        )}
        <span className="section-note">{plural(edges, 'connected pair')}</span>
      </div>
    </details>
  );
}

/** One tag or status to light up, found by typing. */
function HighlightPicker() {
  const derived = useDerived();
  const { field, value } = useStore((s) => s.graph.emphasis);
  const updateGraph = useStore((s) => s.updateGraph);
  const [draft, setDraft] = useState<string | null>(null);
  const list = useId();
  if (!derived) return null;
  const values = field === 'status' ? derived.statuses : derived.tags;
  return (
    <div className="control-row">
      <select
        className="select highlight-field"
        aria-label="Highlight field"
        value={field}
        onChange={(e) => {
          setDraft(null);
          updateGraph({ emphasis: { field: e.target.value as EmphasisField, value: null } });
        }}
      >
        <option value="tag">Tag</option>
        <option value="status">Status</option>
      </select>
      <input
        type="search"
        className="input"
        list={list}
        aria-label={`Highlight this ${field}`}
        placeholder={`Find a ${field}`}
        value={draft ?? value ?? ''}
        onChange={(e) => {
          const text = e.target.value;
          const known = values.some(([v]) => v === text);
          setDraft(known ? null : text);
          updateGraph({ emphasis: { field, value: known ? text : null } });
        }}
      />
      <datalist id={list}>
        {values.map(([v, n]) => (
          <option key={v} value={v}>
            {plural(n, 'page')}
          </option>
        ))}
      </datalist>
    </div>
  );
}
