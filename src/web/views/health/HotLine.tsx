import { HOT_WARNING_SHARE, type HotSummary } from '../../../shared/model.ts';
import { formatNumber } from '../../app/format.ts';
import { PageLink } from '../../components/PageLink.tsx';
import { SeverityBadge } from '../../components/SeverityBadge.tsx';
import { budgetState } from './issues.ts';

/** hot.md against its byte budget, on one line: the meter takes the status color from the warning share on. */
export function HotLine({ hot }: { hot: HotSummary }) {
  const { bytes, budget } = hot;
  const state = budgetState(bytes, budget);
  const percent = budget > 0 ? Math.round((bytes / budget) * 100) : 0;
  // Over budget the scale grows to the actual size, so the budget mark moves inside the bar.
  const max = Math.max(budget, bytes, 1);
  const at = (value: number): string => `${(value / max) * 100}%`;
  const text = `${formatNumber(bytes)} of ${formatNumber(budget)} B · ${percent}%`;

  return (
    <div className="card health-box health-hot">
      {state !== 'ok' && <SeverityBadge severity={state === 'over' ? 'error' : 'warning'} />}
      <span className="health-hot-label">hot.md budget</span>
      <span
        className={`health-meter is-${state}`}
        role="meter"
        aria-label="hot.md size against its budget"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={bytes}
        aria-valuetext={text}
      >
        <span className="health-meter-fill" style={{ width: at(bytes) }} />
        <span
          className="health-meter-mark"
          style={{ left: at(state === 'over' ? budget : budget * HOT_WARNING_SHARE) }}
          title={state === 'over' ? 'Budget' : `Warning above ${Math.round(HOT_WARNING_SHARE * 100)}%`}
        />
      </span>
      <span className="section-note">{text}</span>
      <PageLink id={hot.id} showKind={false}>
        <span className="section-note">Open hot.md</span>
      </PageLink>
    </div>
  );
}
