import { useMemo, type ReactNode } from 'react';
import { KIND_DESCRIPTIONS, KIND_LABELS } from '../../../shared/model.ts';
import { useDerived, type Derived } from '../../app/derived.ts';
import { formatBytes, formatNumber } from '../../app/format.ts';
import { handToGraph, type EmphasisField } from '../../app/store.ts';
import { KindDot } from '../../components/KindBadge.tsx';
import { vaultTotals } from './stats.ts';

const TOP_TAGS = 20;

const emphasize = (field: EmphasisField, value: string): void => handToGraph({ colorBy: 'emphasis', emphasis: { field, value } });

interface Row {
  key: string;
  label: string;
  value: number;
  title?: string;
  dot?: ReactNode;
  onPick?: () => void;
}

/** One series as labelled bars, every value written out. */
function Bars({ title, note, rows, empty }: { title: string; note?: string; rows: Row[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="overview-dist" aria-label={title}>
      <h3 className="kicker">{title}</h3>
      {note && <p className="section-note">{note}</p>}
      {rows.length === 0 && <p className="section-note">{empty}</p>}
      <ul className="overview-bars">
        {rows.map((row) => {
          const content = (
            <>
              <span className="overview-bar-label">
                {row.dot}
                <span>{row.label}</span>
              </span>
              <span className="overview-bar-track" aria-hidden="true">
                <span style={{ width: `${(row.value / max) * 100}%` }} />
              </span>
              <span className="overview-bar-value">{formatNumber(row.value)}</span>
            </>
          );
          return (
            <li key={row.key}>
              {row.onPick ? (
                <button type="button" className="overview-bar" title={row.title} onClick={row.onPick}>
                  {content}
                </button>
              ) : (
                <span className="overview-bar" title={row.title}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const picked = (field: EmphasisField, entries: [string, number][]): Row[] =>
  entries.map(([key, value]) => ({ key, label: key, value, title: `Show ${field} “${key}” on map`, onPick: () => emphasize(field, key) }));

function Content({ derived }: { derived: Derived }) {
  const totals = useMemo(() => vaultTotals(derived), [derived]);
  const figures: [string, string][] = [
    ['Pages', formatNumber(totals.pages)],
    ['Indexed pages', formatNumber(totals.indexed)],
    ['Direct links', formatNumber(totals.links)],
    ['Typed relations', formatNumber(totals.relations)],
    ['Size', formatBytes(totals.bytes)],
    ['Commits', formatNumber(totals.commits)],
  ];
  return (
    <div className="overview-stats">
      <dl className="overview-figures">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="section-note">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="overview-dists">
        <Bars
          title="Pages by kind"
          empty="No pages."
          rows={totals.kinds.map(({ kind, count }) => ({
            key: kind,
            label: KIND_LABELS[kind],
            value: count,
            title: KIND_DESCRIPTIONS[kind],
            dot: <KindDot kind={kind} />,
          }))}
        />
        <Bars
          title="Pages by tag"
          note={derived.tags.length > TOP_TAGS ? `Top ${TOP_TAGS} of ${formatNumber(derived.tags.length)} tags` : undefined}
          empty="No page has tags."
          rows={picked('tag', derived.tags.slice(0, TOP_TAGS))}
        />
        <Bars title="Pages by status" empty="No page sets a status." rows={picked('status', derived.statuses)} />
      </div>
    </div>
  );
}

export function Statistics() {
  const derived = useDerived();
  return derived ? <Content derived={derived} /> : null;
}
