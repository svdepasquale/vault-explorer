import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { isOneSided, OVERSIZED_BYTES, STALE_DAYS, STALE_STATUSES, type HealthCheck, type RecallUsage } from '../../../shared/model.ts';
import { useDerived, type Derived } from '../../app/derived.ts';
import { formatDate, formatNumber, plural } from '../../app/format.ts';
import { handToGraph, useStore } from '../../app/store.ts';
import { useRecallUsage } from '../../app/usage.ts';
import { Fold } from '../../components/Fold.tsx';
import { PageLink } from '../../components/PageLink.tsx';
import { SeverityBadge } from '../../components/SeverityBadge.tsx';
import { CopyButton } from './CopyButton.tsx';
import { useHealthFilters } from './filters.ts';
import { HotLine } from './HotLine.tsx';
import { IssueGroup } from './IssueList.tsx';
import {
  ALL_CHECKS,
  budgetState,
  checkInfo,
  daysSinceUpdated,
  groupByCheck,
  hasFilters,
  healthState,
  longestUntouched,
  matches,
  neverRecalled,
  relationSymmetry,
  oneSided,
  toChecklist,
} from './issues.ts';
import { OversizedTable, StaleTable } from './PageTables.tsx';
import { SymmetryCard } from './SymmetryCard.tsx';
import './health.css';

const FIRST_UNRECALLED = 12;

function PassIcon() {
  return (
    <span className="severity health-pass" aria-hidden="true">
      <span className="severity-icon">✓</span>
    </span>
  );
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="view-section health-section" aria-label={title}>
      <div className="health-heading">
        <h2 className="section-title">{title}</h2>
        {note && <p className="section-note">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function NeverRecalled({ derived, usage }: { derived: Derived; usage: RecallUsage }) {
  const [all, setAll] = useState(false);
  const pages = useMemo(() => neverRecalled(derived.model.pages, usage), [derived, usage]);
  return (
    <Section
      title={`Never recalled · ${formatNumber(pages.length)}`}
      note={`Indexed pages the automatic recall has not pointed to since ${formatDate(usage.since)}, in ${plural(usage.prompts, 'prompt')} with a pointer on this machine · navigation pages left out`}
    >
      <div className="card health-box">
        {pages.length === 0 && <p className="section-note">The recall pointed to every indexed page.</p>}
        <ul className="health-links">
          {(all ? pages : pages.slice(0, FIRST_UNRECALLED)).map((p) => (
            <li key={p.id}>
              <PageLink id={p.id} />
            </li>
          ))}
        </ul>
        {pages.length > FIRST_UNRECALLED && (
          <button type="button" className="btn-link health-all" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${formatNumber(pages.length)}`}
          </button>
        )}
      </div>
    </Section>
  );
}

/** What needs attention first: errors and warnings, then what is worth a review, then what is fine. */
function Health({ derived }: { derived: Derived }) {
  const { model } = derived;
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const usage = useRecallUsage();
  const check = useHealthFilters((s) => s.check);
  const query = useHealthFilters((s) => s.query);
  const update = useHealthFilters((s) => s.update);
  const clear = useHealthFilters((s) => s.clear);
  const scopeTo = useHealthFilters((s) => s.scopeTo);
  useEffect(() => scopeTo(model.vault.root), [model.vault.root, scopeTo]);

  const filters = useMemo(() => ({ check, query }), [check, query]);
  const filtered = hasFilters(filters);
  const state = useMemo(() => healthState(model.health), [model]);
  const groups = useMemo(() => groupByCheck(model.health), [model]);
  const shown = useMemo(() => groups.flatMap((g) => g.issues).filter((i) => matches(i, filters)), [groups, filters]);
  const text = useMemo(() => toChecklist(shown, model.vault.name, filters), [shown, model, filters]);
  const symmetry = useMemo(() => relationSymmetry(model.relations), [model]);
  const untouched = useMemo(() => longestUntouched(model.pages, model.generatedAt), [model]);

  const pagesOf = (wanted: HealthCheck) =>
    shown.flatMap((i) => {
      const page = i.check === wanted && i.page ? derived.pageById.get(i.page) : undefined;
      return page ? [{ page }] : [];
    });
  const stale = pagesOf('stale')
    .map(({ page }) => ({ page, days: daysSinceUpdated(page, model.generatedAt) ?? 0 }))
    .sort((a, b) => b.days - a.days);
  const oversized = pagesOf('oversized');

  // The hot.md finding is its budget line, not a row.
  const listed = groupByCheck(shown.filter((i) => i.check !== 'hot-budget'));
  const wrong = listed.filter((g) => g.severity !== 'info');
  const notes = listed.filter((g) => g.check !== 'stale' && g.check !== 'oversized' && g.severity === 'info');
  const hot = model.hot;
  const hotWrong = hot !== null && budgetState(hot.bytes, hot.budget) !== 'ok';
  const hotShown = hot !== null && (!hotWrong || shown.some((i) => i.check === 'hot-budget'));

  const flaggedChecks = new Set(groups.map((g) => g.check));
  const passing = ALL_CHECKS.filter((c) => !flaggedChecks.has(c));
  const missing = symmetry.rows.reduce((n, r) => n + oneSided(r), 0);

  const showOnGraph = (id: string): void => {
    // In 2D, where a one-sided relation has its own color; a filter left on would hide it, or the page across.
    const relations = (derived.relationsOf.get(id) ?? []).filter(isOneSided);
    const ends = relations.flatMap((r) => derived.pageById.get(r.from === id ? r.to : r.from) ?? []);
    const { hiddenKinds, showArchived } = useStore.getState().graph;
    handToGraph({
      dimension: '2d',
      showAsymmetric: true,
      showRelations: true,
      focusDepth: 1,
      predicate: null,
      hiddenKinds: hiddenKinds.filter((kind) => !ends.some((page) => page.kind === kind)),
      showArchived: showArchived || ends.some((page) => !page.indexed),
    });
    select(id);
  };
  const groupList = (list: typeof listed) => (
    <div className="card health-box health-groups">
      {list.map((group) => (
        <IssueGroup
          key={group.check}
          group={group}
          selected={selected}
          exists={(id) => derived.pageById.has(id)}
          onSelect={select}
          onGraph={showOnGraph}
        />
      ))}
    </div>
  );

  return (
    <div className="view-page">
      <header className="view-head health-head">
        <h1 className="view-title">Health</h1>
        {model.health.length > 0 && (
          <div className="health-tools">
            <input
              type="search"
              className="input health-search"
              placeholder="Filter findings"
              aria-label="Filter findings"
              value={query}
              onChange={(e) => update({ query: e.target.value })}
            />
            <select
              className="select"
              aria-label="Check"
              value={check ?? ''}
              onChange={(e) => update({ check: (e.target.value || null) as HealthCheck | null })}
            >
              <option value="">All checks</option>
              {groups.map((g) => (
                <option key={g.check} value={g.check}>
                  {checkInfo(g.check).label} ({formatNumber(g.issues.length)})
                </option>
              ))}
              {check && !flaggedChecks.has(check) && <option value={check}>{checkInfo(check).label} (0)</option>}
            </select>
            <CopyButton text={text} count={shown.length} />
          </div>
        )}
      </header>

      <div className="health-state">
        {state.errors ? (
          <SeverityBadge severity="error" compact />
        ) : state.warnings ? (
          <SeverityBadge severity="warning" compact />
        ) : (
          <PassIcon />
        )}
        <div>
          <p className="section-title">{state.title}</p>
          <p>{state.detail}</p>
        </div>
      </div>

      {filtered && (
        <p className="section-note">
          Showing {formatNumber(shown.length)} of {plural(model.health.length, 'finding')} ·{' '}
          <button type="button" className="btn-link" onClick={clear}>
            Clear filters
          </button>
        </p>
      )}

      {(wrong.length > 0 || (hotWrong && hotShown)) && (
        <Section title="Errors and warnings">
          {hotWrong && hotShown && <HotLine hot={hot} />}
          {wrong.length > 0 && groupList(wrong)}
        </Section>
      )}

      {(!filtered || stale.length > 0) && (
        <Section
          title={`Stale pages · ${formatNumber(stale.length)}`}
          note={`Status ${STALE_STATUSES.join(', ')}, no update for more than ${STALE_DAYS} days`}
        >
          {stale.length === 0 && <p className="section-note">No stale page.</p>}
          {stale.length > 0 && (
            <div className="card health-box">
              <StaleTable rows={stale} />
            </div>
          )}
          {!filtered && untouched.length > 0 && (
            <Fold title="Longest untouched" note="Pages with one of those statuses, oldest first">
              <div className="card health-box">
                <StaleTable rows={untouched} />
              </div>
            </Fold>
          )}
        </Section>
      )}

      {(!filtered || oversized.length > 0) && (
        <Section title={`Oversized pages · ${formatNumber(oversized.length)}`} note={`Over ${formatNumber(OVERSIZED_BYTES / 1024)} KB`}>
          {oversized.length === 0 && <p className="section-note">No oversized page.</p>}
          {oversized.length > 0 && (
            <div className="card health-box">
              <OversizedTable rows={oversized} />
            </div>
          )}
        </Section>
      )}

      {!hotWrong && hotShown && !filtered && <HotLine hot={hot} />}

      {!filtered && usage && <NeverRecalled derived={derived} usage={usage} />}

      {notes.length > 0 && <Section title="Other notes">{groupList(notes)}</Section>}

      {shown.length === 0 && filtered && <p className="section-note">No finding matches these filters.</p>}

      <div className="health-folds">
        <Fold title="Passing checks" note={`${formatNumber(passing.length)} of ${formatNumber(ALL_CHECKS.length)}`}>
          <ul className="card health-box health-passing">
            {passing.map((c) => (
              <li key={c}>
                <PassIcon />
                <span>
                  <strong>{checkInfo(c).label}</strong> <span className="section-note">{checkInfo(c).description}</span>
                </span>
              </li>
            ))}
          </ul>
        </Fold>
        {symmetry.rows.length > 0 && (
          <Fold title="Relation symmetry" note={missing ? plural(missing, 'one-sided relation') : 'Complete'} open={missing > 0}>
            <SymmetryCard
              relations={model.relations}
              onPick={(predicate) => {
                update({ check: 'relation-asymmetric', query: predicate });
                document.querySelector('.health-view')?.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </Fold>
        )}
      </div>
    </div>
  );
}

export default function HealthView() {
  const derived = useDerived();
  return <div className="view-scroll health-view">{derived && <Health derived={derived} />}</div>;
}
