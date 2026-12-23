import { useState } from 'react';
import type { ChangeStatus } from '../../../shared/model.ts';
import { commitUrl, plural } from '../../app/format.ts';
import { KindDot } from '../../components/KindBadge.tsx';
import { PageLink } from '../../components/PageLink.tsx';
import type { PageChange, PageRow } from './changes.ts';
import { dayKey, formatShortDay, formatTime } from './data.ts';

const STATUS_LABEL: Record<ChangeStatus, string> = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed' };

/** `14:02`, with the day in front when the list spans more than the one it is under. */
function when(time: number, day: string | null): string {
  return day === null || dayKey(time) === day ? formatTime(time) : `${formatShortDay(time)}, ${formatTime(time)}`;
}

function CommitLine({ change, remote, day }: { change: PageChange; remote: string | null; day: string | null }) {
  const { commit, status } = change;
  const url = commitUrl(remote, commit.hash);
  const hash = commit.hash.slice(0, 7);
  return (
    <li className="timeline-commit">
      <span className="timeline-commit-time">{when(change.time, day)}</span>
      <span className={`change change-${status}`} title={STATUS_LABEL[status]}>
        {status}
      </span>
      <span className="timeline-commit-subject">{change.subject}</span>
      {url ? (
        <a className="mono timeline-commit-hash" href={url} target="_blank" rel="noopener noreferrer" title="Open the commit">
          {hash}
        </a>
      ) : (
        <span className="mono timeline-commit-hash">{hash}</span>
      )}
    </li>
  );
}

function Row({ row, remote, day }: { row: PageRow; remote: string | null; day: string | null }) {
  const [open, setOpen] = useState(false);
  const last = row.changes[0];
  if (!last) return null;
  return (
    <li className="timeline-row">
      <div className="timeline-row-head">
        <div className="timeline-row-page">
          {row.live ? (
            <PageLink id={row.id} />
          ) : (
            <span className="timeline-row-gone" title={row.id}>
              <KindDot kind={row.kind} />
              <span className="timeline-row-gone-name">{row.name}</span>
            </span>
          )}
          {!row.live && <span className="timeline-row-tag">deleted</span>}
          {row.created && <span className="timeline-row-tag">new</span>}
          {row.renamedFrom && (
            <span className="timeline-row-tag" title={`Renamed from ${row.renamedFrom}`}>
              renamed
            </span>
          )}
        </div>
        <button type="button" className="timeline-row-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="timeline-row-subject">{last.subject}</span>
          <span className="timeline-row-time">{when(last.time, day)}</span>
          <span className="timeline-row-count">{plural(row.changes.length, 'change')}</span>
          <span className="timeline-row-chevron" aria-hidden="true">
            ›
          </span>
        </button>
      </div>
      {open && (
        <div className="timeline-row-commits">
          {row.renamedFrom && <p className="section-note">Renamed from {row.renamedFrom}</p>}
          <ol>
            {row.changes.map((change) => (
              <CommitLine key={change.commit.hash} change={change} remote={remote} day={day} />
            ))}
          </ol>
        </div>
      )}
    </li>
  );
}

/** One row per page. `day` is the day whose times need no date: null when every one of them does. */
export function PageRows({ rows, remote, day }: { rows: readonly PageRow[]; remote: string | null; day: string | null }) {
  return (
    <ul className="card timeline-rows">
      {rows.map((row) => (
        <Row key={row.id} row={row} remote={remote} day={day} />
      ))}
    </ul>
  );
}
