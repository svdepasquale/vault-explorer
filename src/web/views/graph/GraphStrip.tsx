import type { ReactNode } from 'react';
import type { HotItem, Page } from '../../../shared/model.ts';
import { formatDate, formatNumber, plural, shortLabel } from '../../app/format.ts';
import { useSeen } from '../../app/seen.ts';
import { useStore } from '../../app/store.ts';
import { OVER_GRAPH } from './overlays.ts';
import type { RegionMap } from './regions.ts';
import type { StyleContext } from './style.ts';

const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

export interface GraphStripProps {
  size: 'wide' | 'compact' | 'narrow';
  ctx: Omit<StyleContext, 'hovered' | 'near'>;
  map: RegionMap | null;
  /** The region a close view of the map is about. */
  framed: number | null;
  /** Pages shown before a focus narrows them. */
  among: number;
  /** Pages changed since the last visit; null when no visit was marked. */
  fresh: Page[] | null;
  threads: Map<string, HotItem[]>;
  /** When the first page on the graph was born. */
  start: number | null;
  onFit: () => void;
}

/** The line over the graph: what narrows it, and how to leave that; else what is new and what is open. */
export function GraphStrip(props: GraphStripProps) {
  const { size, ctx, map, framed, among, fresh, threads, start, onFit } = props;
  const { derived, highlight, settings, selected, time, visible } = ctx;
  const setHighlight = useStore((s) => s.setHighlight);
  const setTime = useStore((s) => s.setTimeCursor);
  const updateGraph = useStore((s) => s.updateGraph);
  const setMarks = useStore((s) => s.setThreadMarks);
  const marks = useStore((s) => s.threadMarks);
  const [seen, markSeen] = useSeen(derived.model.vault.root);
  const narrow = size === 'narrow';
  const onGraph = (ids: string[]): string => {
    const drawn = ids.filter((id) => visible.has(id)).length;
    return `${formatNumber(drawn)} on ${map ? 'map' : 'graph'} · ${formatNumber(ids.length - drawn)} outside`;
  };

  let banner: ReactNode = null;
  if (highlight && 'query' in highlight) {
    const pages = Object.keys(highlight.ranks);
    const passages = Object.values(highlight.ranks).reduce((n, ranks) => n + ranks.length, 0);
    banner = (
      <Chip>
        <span className="chip-text">
          Recall <strong>“{highlight.query}”</strong>
        </span>
        <span className="chip-note">
          {plural(passages, 'passage')} · {plural(pages.length, 'page')} · {onGraph(pages)}
        </span>
        <ChipButton onClick={() => setHighlight(null)}>Clear</ChipButton>
      </Chip>
    );
  } else if (time !== null) {
    const early = start !== null && time < start;
    banner = (
      <Chip>
        <span
          className="chip-text"
          title="Today’s pages and links, each from the first date known for it: what was deleted since is not shown."
        >
          {early
            ? `No pages from today’s ${map ? 'map' : 'graph'} existed yet`
            : `Growth of today’s ${map ? 'map' : 'graph'} · ${formatDate(new Date(time).toISOString())}`}
        </span>
        {early && <ChipButton onClick={() => setTime(start)}>Jump to first page</ChipButton>}
      </Chip>
    );
  } else if (settings.focusDepth > 0 && selected !== null && visible.has(selected)) {
    banner = (
      <Chip>
        <span className="chip-text">
          {plural(settings.focusDepth, 'hop')} from <strong>{shortLabel(selected)}</strong>
        </span>
        <span className="chip-note">
          {formatNumber(visible.size)} of {plural(among, 'page')}
        </span>
        <ChipButton onClick={() => updateGraph({ focusDepth: 0 })}>Show all</ChipButton>
      </Chip>
    );
  }

  const region = framed === null ? undefined : map?.regions[framed];
  const last = derived.model.commits.at(-1);
  const mark = (): void => {
    if (last) markSeen({ hash: last.hash, date: last.date });
  };
  const showing = highlight !== null && 'since' in highlight;

  return (
    <div className="graph-strip">
      {region && !banner && (
        <Chip>
          <span className="chip-text">
            <strong>{region.name}</strong> · {plural(region.pages.length, 'page')}
          </span>
          <ChipButton onClick={onFit}>Fit all</ChipButton>
        </Chip>
      )}
      {banner}
      {!banner && last && (seen === null || (fresh && fresh.length > 0)) && !(narrow && region) && (
        <Chip>
          {seen === null || !fresh ? (
            <span className="chip-text">{narrow ? 'Changes' : 'Track changes'}</span>
          ) : (
            <>
              <span className="chip-text" title={`Pages changed since ${formatDate(seen.date)}`}>
                {narrow ? (
                  <>
                    <RingIcon /> {formatNumber(fresh.length)}
                  </>
                ) : (
                  `${plural(fresh.length, 'page')} changed since ${SHORT_DATE.format(Date.parse(seen.date))}`
                )}
              </span>
              {showing && !narrow && <span className="chip-note">{onGraph(fresh.map((p) => p.id))}</span>}
              <ChipButton onClick={() => setHighlight(showing ? null : { since: seen })}>{showing ? 'Hide' : 'Show'}</ChipButton>
            </>
          )}
          <ChipButton onClick={mark} title="Remember the newest commit as the last one you have seen">
            Mark as seen
          </ChipButton>
        </Chip>
      )}
      {!banner && map && threads.size > 0 && !(narrow && region) && (
        <button
          type="button"
          className={`chip chip-toggle${marks ? '' : ' off'}`}
          aria-pressed={marks}
          title={`${marks ? 'Hide' : 'Show'} the marks of the pages named in the open threads of hot.md`}
          onClick={() => setMarks(!marks)}
          {...OVER_GRAPH}
        >
          <BookmarkIcon /> {narrow ? formatNumber(threads.size) : plural(threads.size, 'thread page')}
        </button>
      )}
    </div>
  );
}

const Chip = ({ children }: { children: ReactNode }) => (
  <div className="chip" role="status" {...OVER_GRAPH}>
    {children}
  </div>
);

const ChipButton = ({ children, onClick, title }: { children: ReactNode; onClick: () => void; title?: string }) => (
  <button type="button" className="chip-button" onClick={onClick} title={title}>
    {children}
  </button>
);

/** The two marks of the map, as it draws them. */
export const RingIcon = () => (
  <svg className="mark-icon" width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
    <circle r="2.8" fill="var(--ink-3)" />
    <circle r="5.5" fill="none" stroke="var(--ink)" strokeWidth="1.5" />
  </svg>
);

export const BookmarkIcon = () => (
  <svg className="mark-icon" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <path d="M3.5 2.5h7v9l-3.5 -2.7l-3.5 2.7z" fill="var(--ink)" />
  </svg>
);
