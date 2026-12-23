import { useEffect, useState } from 'react';
import type { Derived } from '../../app/derived.ts';
import { plural } from '../../app/format.ts';
import type { Palette } from '../../app/palette.ts';
import { handToGraph, useStore } from '../../app/store.ts';
import { ActivityCalendar } from './ActivityCalendar.tsx';
import { dayKey, dayStart, endOfDay, formatDay, type TimelineData } from './data.ts';

interface DayChoiceProps {
  data: TimelineData;
  day: string | null;
  onDay: (day: string | null) => void;
}

/** The picked day, and the map as it stood at the end of it. */
function DayChoice({ data, day, onDay }: DayChoiceProps) {
  const timeCursor = useStore((s) => s.timeCursor);
  const startKey = dayKey(data.start);
  const picked = day ? data.dayIndex.get(day) : undefined;
  // What the field shows. Browsers report a date while it is being typed (year 2, 20, 202, 2026),
  // and putting the last valid day back at each step would wipe the digits typed so far.
  const [draft, setDraft] = useState(day ?? '');
  useEffect(() => setDraft(day ?? ''), [day]);

  const travel = (): void => {
    if (!day) return;
    handToGraph({ dimension: 'map' });
    // End of the local day, so that day's own commits are part of the snapshot; today is just "now".
    useStore.getState().setTimeCursor(day >= data.todayKey ? null : endOfDay(dayStart(day)));
  };

  return (
    <div className="timeline-choice">
      <label className="kicker" htmlFor="timeline-day">
        Day
      </label>
      <input
        id="timeline-day"
        type="date"
        className="input timeline-date"
        min={startKey}
        max={data.todayKey}
        value={draft}
        onChange={(e) => {
          const value = e.target.value;
          setDraft(value);
          if (!value) onDay(null);
          else if (value >= startKey && value <= data.todayKey) onDay(value);
        }}
        // A date left out of range goes back to the day the button names.
        onBlur={() => setDraft(day ?? '')}
      />
      <p className="section-note" role="status">
        {picked ? `${plural(picked.count, 'commit')}, listed under History` : 'Pick a day here or in the calendar'}
      </p>
      <button type="button" className="btn btn-primary btn-small" disabled={!day} onClick={travel}>
        {day ? `Show map as of ${formatDay(day)}` : 'Show map as of…'}
      </button>
      {day && (
        <button type="button" className="btn btn-ghost btn-small" onClick={() => onDay(null)}>
          Clear
        </button>
      )}
      {timeCursor !== null && (
        <p className="section-note" role="status">
          Map set to {formatDay(timeCursor)} ·{' '}
          <button type="button" className="btn-link" onClick={() => useStore.getState().setTimeCursor(null)}>
            back to now
          </button>
        </p>
      )}
    </div>
  );
}

export function Activity({ derived, palette, data, day, onDay }: DayChoiceProps & { derived: Derived; palette: Palette }) {
  return (
    <section className="view-section" aria-labelledby="timeline-activity-title">
      <header className="timeline-section-head">
        <h2 className="section-title" id="timeline-activity-title">
          Activity
        </h2>
        <p className="section-note">Commits per day</p>
      </header>
      <div className="card timeline-card timeline-activity">
        {/* No wider than its cells at their largest, so the day sits beside them. */}
        <div className="timeline-activity-calendar" style={{ maxWidth: data.weeks * 30 + 36 }}>
          <ActivityCalendar data={data} commits={derived.model.commits} palette={palette} day={day} onDay={onDay} />
        </div>
        <DayChoice data={data} day={day} onDay={onDay} />
      </div>
    </section>
  );
}
