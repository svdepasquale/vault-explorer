import { useMemo, useState, type ReactNode } from 'react';
import { useDerived } from '../../app/derived.ts';
import { formatDate, formatNumber, plural } from '../../app/format.ts';
import { Fold } from '../../components/Fold.tsx';
import { PageLink } from '../../components/PageLink.tsx';
import { Digest } from './Digest.tsx';
import { Statistics } from './Statistics.tsx';
import { ACTIVE_DAYS, mostActive, mostLinked, NEW_DAYS, newPairs, type NewPair, type PageCount } from './stats.ts';
import './overview.css';

const FIRST_PAIRS = 10;

function Ranking({ title, note, rows, unit, empty }: { title: string; note: string; rows: PageCount[]; unit: string; empty: ReactNode }) {
  return (
    <section className="view-section" aria-label={title}>
      <div className="overview-heading">
        <h2 className="section-title">{title}</h2>
        <p className="section-note">{note}</p>
      </div>
      <div className="card overview-box">
        {rows.length === 0 && <p className="section-note overview-empty">{empty}</p>}
        <ol className="overview-list">
          {rows.map((row) => (
            <li key={row.page.id} className="overview-rank">
              <PageLink id={row.page.id} />
              <span className="section-note">{plural(row.value, unit)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Connections({ pairs }: { pairs: NewPair[] }) {
  const [all, setAll] = useState(false);
  const title = `New connections · ${NEW_DAYS} days`;
  return (
    <section className="view-section" aria-label={title}>
      <div className="overview-heading">
        <h2 className="section-title">{title}</h2>
        <p className="section-note">
          {pairs.length ? `${plural(pairs.length, 'pair')} of pages first linked · navigation pages left out` : ''}
        </p>
      </div>
      <div className="card overview-box">
        {pairs.length === 0 && <p className="section-note overview-empty">No two pages were first linked in the last {NEW_DAYS} days.</p>}
        <ul className="overview-list">
          {(all ? pairs : pairs.slice(0, FIRST_PAIRS)).map((pair) => (
            <li key={`${pair.a} ${pair.b}`} className="overview-pair">
              <span className="overview-pair-pages">
                <PageLink id={pair.a} />
                <span className="overview-pair-join" aria-hidden="true">
                  —
                </span>
                <PageLink id={pair.b} />
              </span>
              <span className="section-note overview-pair-how">{pair.relations.join(', ') || 'link'}</span>
              <span className="section-note overview-pair-date">{formatDate(pair.since)}</span>
            </li>
          ))}
        </ul>
        {pairs.length > FIRST_PAIRS && (
          <button type="button" className="btn-link overview-all" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${formatNumber(pairs.length)}`}
          </button>
        )}
      </div>
    </section>
  );
}

export default function OverviewView() {
  const derived = useDerived();
  const lists = useMemo(
    () => (derived ? { active: mostActive(derived), linked: mostLinked(derived), pairs: newPairs(derived) } : null),
    [derived],
  );
  if (!derived || !lists) return null;
  const { hot } = derived.model;

  return (
    <div className="view-scroll">
      <div className="view-page">
        <header className="view-head">
          <h1 className="view-title">Overview</h1>
          {hot && (
            <PageLink id={hot.id} showKind={false}>
              <span className="section-note">Open hot.md</span>
            </PageLink>
          )}
        </header>

        {hot ? <Digest hot={hot} /> : <p className="section-note">This vault has no hot.md, so there are no open threads to show.</p>}

        <div className="overview-pairs-of-lists">
          <Ranking
            title={`Most active · ${ACTIVE_DAYS} days`}
            note="Commits per page"
            rows={lists.active}
            unit="commit"
            empty={`No page changed in the last ${ACTIVE_DAYS} days.`}
          />
          <Ranking title="Most linked" note="Pages linking in" rows={lists.linked} unit="page" empty="No page is linked yet." />
        </div>

        <Connections pairs={lists.pairs} />

        <Fold title="Vault statistics" note="Totals and pages by kind, tag and status">
          <Statistics />
        </Fold>
      </div>
    </div>
  );
}
