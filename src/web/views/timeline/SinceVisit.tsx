import { useMemo, useState } from 'react';
import type { Derived } from '../../app/derived.ts';
import { formatNumber, plural } from '../../app/format.ts';
import { changedPages, commitsSince, type SeenMark } from '../../app/seen.ts';
import { hasCell } from '../../app/map-pages.ts';
import { handToGraph, hiddenOnGraph, useStore } from '../../app/store.ts';
import { groupPages, type Touch, totals } from './changes.ts';
import { dayKey, formatDay } from './data.ts';
import { PageRows } from './PageRows.tsx';

const ROWS_SHOWN = 50;

interface SinceVisitProps {
  derived: Derived;
  /** `followRenames` of the model's commits. */
  touches: readonly Touch[][];
  seen: SeenMark | null;
}

/** What was written since the user last marked the vault as seen: page by page, and on the map. */
export function SinceVisit({ derived, touches, seen }: SinceVisitProps) {
  const graph = useStore((s) => s.graph);
  const [limit, setLimit] = useState(ROWS_SHOWN);
  const { commits, vault } = derived.model;
  const { fresh, rows } = useMemo(() => {
    const fresh = seen ? commitsSince(commits, seen) : [];
    const wanted = new Set(fresh);
    const indices = commits.flatMap((c, i) => (wanted.has(c) ? [i] : []));
    return { fresh, rows: groupPages(commits, touches, indices, derived.pageById) };
  }, [commits, touches, seen, derived]);

  const sum = totals(rows);
  // Only these light up at once; the hidden ones are handed over too, for when the map is told to show them.
  const drawn = changedPages(fresh, derived.pageById).filter((page) => hasCell(derived, page.id) && !hiddenOnGraph(page, graph)).length;
  const since = seen ? formatDay(Date.parse(seen.date)) : null;

  const showOnMap = (): void => {
    if (!seen) return;
    // A highlighted tag left on would keep most of these pages gray.
    const { colorBy } = useStore.getState().graph;
    handToGraph({ dimension: 'map', ...(colorBy === 'emphasis' ? { colorBy: 'kind' } : {}) });
    useStore.getState().setHighlight({ since: seen });
  };

  return (
    <section className="view-section" aria-labelledby="timeline-since-title">
      <header className="timeline-section-head">
        <h2 className="section-title" id="timeline-since-title">
          Since last visit
        </h2>
        {rows.length > 0 && (
          <>
            <p className="section-note">
              {plural(sum.pages, 'page')} · {plural(fresh.length, 'commit')} · {formatNumber(sum.created)} created ·{' '}
              {formatNumber(sum.deleted)} deleted
            </p>
            <button
              type="button"
              className="btn btn-small timeline-head-action"
              disabled={drawn === 0}
              onClick={showOnMap}
              title={
                drawn > 0
                  ? `Light up on the map the ${plural(drawn, 'page')} created or changed since ${since}`
                  : `No page changed since ${since} is shown on the map`
              }
            >
              Show on map
            </button>
          </>
        )}
      </header>
      {rows.length > 0 ? (
        <PageRows rows={rows.slice(0, limit)} remote={vault.remote} day={dayKey(Date.now())} />
      ) : (
        <p className="timeline-empty">
          {since
            ? `Nothing new since ${since}.`
            : 'No visit is marked yet. “Mark as seen” keeps this point, and what is written after it is listed here.'}
        </p>
      )}
      {rows.length > limit && (
        <div className="timeline-more">
          <button type="button" className="btn btn-small" onClick={() => setLimit(limit + ROWS_SHOWN)}>
            Show {Math.min(ROWS_SHOWN, rows.length - limit)} more pages
          </button>
          <span className="section-note">{formatNumber(rows.length - limit)} left</span>
        </div>
      )}
    </section>
  );
}
