import { useMemo, useState } from 'react';
import type { Derived } from '../../app/derived.ts';
import { formatNumber, plural } from '../../app/format.ts';
import { groupPages, type Touch } from './changes.ts';
import { type DayCell, formatWeekday, type TimelineData } from './data.ts';
import { PageRows } from './PageRows.tsx';

const FIRST_DAYS = 3;
const MORE_DAYS = 7;

interface HistoryProps {
  derived: Derived;
  touches: readonly Touch[][];
  data: TimelineData;
  /** The day picked under Activity: only that one is listed. */
  day: string | null;
  onDay: (day: string | null) => void;
}

function Day({ cell, derived, touches }: { cell: DayCell; derived: Derived; touches: readonly Touch[][] }) {
  const { commits, vault } = derived.model;
  const rows = useMemo(() => groupPages(commits, touches, cell.commits, derived.pageById), [cell, commits, touches, derived]);
  return (
    <div className="timeline-day">
      <header className="timeline-section-head">
        <h3 className="timeline-day-title">{formatWeekday(cell.time)}</h3>
        <p className="section-note">
          {plural(rows.length, 'page')} · {plural(cell.count, 'commit')}
        </p>
      </header>
      {rows.length > 0 && <PageRows rows={rows} remote={vault.remote} day={cell.key} />}
    </div>
  );
}

/** Day by day, newest first, and within a day page by page. Days are added as asked for. */
export function History({ derived, touches, data, day, onDay }: HistoryProps) {
  const [limit, setLimit] = useState(FIRST_DAYS);
  const active = useMemo(() => data.days.filter((d) => d.count > 0).reverse(), [data]);
  const picked = day ? data.dayIndex.get(day) : undefined;
  const shown = picked ? [picked] : active.slice(0, limit);
  const left = picked ? 0 : active.length - shown.length;

  return (
    <section className="view-section" aria-labelledby="timeline-history-title">
      <header className="timeline-section-head">
        <h2 className="section-title" id="timeline-history-title">
          History
        </h2>
        {picked && (
          <button type="button" className="btn btn-small timeline-head-action" onClick={() => onDay(null)}>
            Show all days
          </button>
        )}
      </header>
      {shown.map((cell) => (
        <Day key={cell.key} cell={cell} derived={derived} touches={touches} />
      ))}
      {left > 0 && (
        <div className="timeline-more">
          <button type="button" className="btn btn-small" onClick={() => setLimit(limit + MORE_DAYS)}>
            Show {plural(Math.min(MORE_DAYS, left), 'earlier day')}
          </button>
          <span className="section-note">{formatNumber(left)} left</span>
        </div>
      )}
    </section>
  );
}
