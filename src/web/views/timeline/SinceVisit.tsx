import type { Commit } from '../../../shared/model.ts';
import type { Derived } from '../../app/derived.ts';
import { formatNumber, plural } from '../../app/format.ts';
import { changedPages, type SeenMark } from '../../app/seen.ts';
import { handToGraph, hiddenOnGraph, useStore } from '../../app/store.ts';
import { formatDay } from './data.ts';

interface SinceVisitProps {
  derived: Derived;
  seen: SeenMark | null;
  /** The commits after the mark. */
  fresh: Commit[];
  only: boolean;
  onOnly: (only: boolean) => void;
  onMark: (mark: SeenMark) => void;
}

/** What was written since the user last marked the vault as seen: a filter on the feed, and its pages on the graph. */
export function SinceVisit({ derived, seen, fresh, only, onOnly, onMark }: SinceVisitProps) {
  const graph = useStore((s) => s.graph);
  const pages = changedPages(fresh, derived.pageById);
  // Only these light up at once; the hidden ones are handed over too, for when the graph is told to show them.
  const drawn = pages.filter((page) => !hiddenOnGraph(page, graph)).length;
  const last = derived.model.commits.at(-1);
  const day = seen ? formatDay(Date.parse(seen.date)) : null;

  const showPages = (): void => {
    if (!seen) return;
    // A highlighted tag left on would keep most of these pages gray.
    handToGraph(useStore.getState().graph.colorBy === 'emphasis' ? { colorBy: 'kind' } : {});
    useStore.getState().setHighlight({ since: seen.date, ranks: Object.fromEntries(pages.map((page) => [page.id, 1])) });
  };

  return (
    <div className="timeline-feed-since">
      {fresh.length > 0 ? (
        <>
          <label className="check" title={`Commits after the last one marked as seen, of ${day}`}>
            <input type="checkbox" checked={only} onChange={(e) => onOnly(e.target.checked)} />
            Since last visit ({formatNumber(fresh.length)})
          </label>
          <button
            type="button"
            className="btn btn-small"
            disabled={drawn === 0}
            onClick={showPages}
            title={
              drawn > 0
                ? `Light up on the graph the ${plural(drawn, 'page')} created or changed since ${day}`
                : `No page changed since ${day} is shown on the graph`
            }
          >
            Show on graph
          </button>
        </>
      ) : (
        <span className="timeline-feed-since-none">{day ? `Nothing new since ${day}` : 'Mark this point to see later what is new'}</span>
      )}
      <button
        type="button"
        className="btn btn-small"
        disabled={!last || seen?.hash === last.hash}
        onClick={() => last && onMark({ hash: last.hash, date: last.date })}
        title="Remember the newest commit as the last one you have seen"
      >
        Mark as seen
      </button>
    </div>
  );
}
