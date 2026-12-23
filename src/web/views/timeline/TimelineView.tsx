import { useMemo, useState } from 'react';
import { useDerived } from '../../app/derived.ts';
import { useSeen } from '../../app/seen.ts';
import { usePalette } from '../../app/theme.ts';
import { plural } from '../../app/format.ts';
import { Fold } from '../../components/Fold.tsx';
import { Activity } from './Activity.tsx';
import { followRenames } from './changes.ts';
import { buildTimeline, formatDay, formatTime } from './data.ts';
import { LinksGrowthChart, PagesGrowthChart } from './GrowthCharts.tsx';
import { History } from './History.tsx';
import { Lifelines } from './Lifelines.tsx';
import { SinceVisit } from './SinceVisit.tsx';
import './timeline.css';

export default function TimelineView() {
  const derived = useDerived();
  const palette = usePalette();
  const [pickedDay, setDay] = useState<string | null>(null);
  const [seen, markSeen] = useSeen(derived?.model.vault.root ?? '');
  const data = useMemo(() => (derived ? buildTimeline(derived) : null), [derived]);
  const touches = useMemo(() => followRenames(derived?.model.commits ?? []), [derived]);

  if (!derived) return null;
  const last = derived.model.commits.at(-1);
  if (!data || !last) {
    return (
      <div className="app-empty">
        <p className="app-empty-title">No history to show</p>
        <p className="app-empty-detail">
          Changes are read from git commits that touch wiki/, and this vault has none
          {derived.model.vault.capabilities.git ? '' : ' (it is not a git repository)'}.
        </p>
      </div>
    );
  }

  // A day picked before a reload (or in another vault) may not exist any more.
  const day = pickedDay && data.dayIndex.has(pickedDay) ? pickedDay : null;
  const marked = seen ? Date.parse(seen.date) : null;

  return (
    <div className="view-scroll timeline-root">
      <div className="view-page">
        <header className="view-head">
          <h1 className="view-title">Changes</h1>
          <p className="section-note">
            {marked === null ? 'Not marked as seen yet' : `Seen up to ${formatDay(marked)}, ${formatTime(marked)}`}
          </p>
          <button
            type="button"
            className="btn btn-small timeline-head-action"
            disabled={seen?.hash === last.hash}
            onClick={() => markSeen({ hash: last.hash, date: last.date })}
            title="Remember the newest commit as the last one you have seen"
          >
            Mark as seen
          </button>
        </header>

        <SinceVisit key={seen?.hash ?? ''} derived={derived} touches={touches} seen={seen} />
        <Activity derived={derived} palette={palette} data={data} day={day} onDay={setDay} />
        <History derived={derived} touches={touches} data={data} day={day} onDay={setDay} />

        <Fold title="Growth" note="Pages and links, day by day">
          <div className="card timeline-card">
            <PagesGrowthChart data={data} palette={palette} day={day} />
            <LinksGrowthChart data={data} palette={palette} day={day} />
          </div>
        </Fold>
        <Fold title="Lifelines" note={`${plural(data.lifelines.length, 'page')}, oldest first`}>
          <div className="card timeline-card">
            <Lifelines data={data} palette={palette} day={day} />
          </div>
        </Fold>
      </div>
    </div>
  );
}
