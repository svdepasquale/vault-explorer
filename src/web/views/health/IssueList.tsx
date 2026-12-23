import type { MouseEvent } from 'react';
import type { HealthCheck } from '../../../shared/model.ts';
import { formatNumber } from '../../app/format.ts';
import { PageLink } from '../../components/PageLink.tsx';
import { SeverityBadge } from '../../components/SeverityBadge.tsx';
import { checkInfo, type CheckGroup } from './issues.ts';

/** How the second page of an issue relates to the first. */
const OTHER_LABEL: Partial<Record<HealthCheck, string>> = {
  'relation-asymmetric': 'declared on',
  'link-ambiguous': 'resolved to',
  'relation-unknown-predicate': 'target',
};

// Links and buttons inside a row act on their own; the row click must not follow.
const stop = (e: MouseEvent): void => e.stopPropagation();

/** The findings of one check, one row each. */
export function IssueGroup({
  group,
  selected,
  exists,
  onSelect,
  onGraph,
}: {
  group: CheckGroup;
  selected: string | null;
  exists: (id: string) => boolean;
  onSelect: (id: string) => void;
  onGraph: (id: string) => void;
}) {
  const info = checkInfo(group.check);
  const showOther = group.issues.some((i) => i.other);
  const showGraph = group.check === 'relation-asymmetric';
  const columns = ['max-content', 'fit-content(16rem)', 'minmax(0, 1fr)'];
  if (showOther) columns.push('fit-content(19rem)');
  if (showGraph) columns.push('max-content');
  const titleId = `health-group-${group.check}`;

  return (
    <section className="health-group" aria-labelledby={titleId}>
      <header className="health-group-header">
        <h3 id={titleId} className="health-group-title">
          {info.label}
        </h3>
        <span className="count">{formatNumber(group.issues.length)}</span>
        <span className="health-group-desc">{info.description}</span>
      </header>
      <ul className="health-rows" style={{ gridTemplateColumns: columns.join(' ') }}>
        {group.issues.map((issue) => {
          const page = issue.page;
          const current = page !== null && page === selected;
          const open = page !== null && exists(page) ? () => onSelect(page) : undefined;
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: whole-row click is a mouse shortcut; the page link inside is the keyboard path
            <li
              key={`${issue.check}:${page ?? ''}:${issue.other ?? ''}:${issue.message}`}
              className={`health-row${open ? ' health-clickable' : ''}${current ? ' health-current' : ''}`}
              aria-current={current ? 'true' : undefined}
              onClick={open}
            >
              <span className="health-cell">
                <SeverityBadge severity={issue.severity} />
              </span>
              {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: only stops the row shortcut from firing twice */}
              <span className="health-cell health-cell-page" onClick={stop}>
                {page ? <PageLink id={page} /> : <span className="health-muted">no page</span>}
              </span>
              <span className="health-cell health-row-msg">{issue.message}</span>
              {showOther && (
                // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: only stops the row shortcut from firing twice
                <span className="health-cell health-cell-other" onClick={stop}>
                  {issue.other && (
                    <>
                      <span className="health-other-label">{OTHER_LABEL[group.check] ?? 'with'}</span>
                      <PageLink id={issue.other} />
                    </>
                  )}
                </span>
              )}
              {showGraph && (
                <span className="health-cell health-cell-action">
                  {page && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small health-graph-btn"
                      title="Open the 2D graph on this page, with one-sided relations marked"
                      onClick={(e) => {
                        e.stopPropagation();
                        onGraph(page);
                      }}
                    >
                      Show in 2D
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
