import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { calendarDaysSince } from '../../app/dates.ts';
import { useDerived } from '../../app/derived.ts';
import { formatDate, formatNumber, plural } from '../../app/format.ts';
import { type RegionPlace, useStore } from '../../app/store.ts';
import { threadPages } from '../../app/threads.ts';
import { PageLink } from '../../components/PageLink.tsx';
import { useMap } from './map-memory.ts';
import { regionWith } from './map-look.ts';
import { type PagePair, pairWording, type RegionTie, regionLinks, tellingTags } from './region-links.ts';
import { hubOf, type RegionMap } from './regions.ts';
import { pagesShown } from './style.ts';

const PAIRS_SHOWN = 10;

/** The panel of a region: what holds it together, and the pairs of pages behind each tie to the others. */
export default function RegionPanel({ place }: { place: RegionPlace }) {
  const derived = useDerived();
  return derived && <Panel key={place.hub} place={place} derived={derived} />;
}

function Panel({ place, derived }: { place: RegionPlace; derived: NonNullable<ReturnType<typeof useDerived>> }) {
  const { map, graph } = useMap(derived);
  const settings = useStore((s) => s.graph);
  const time = useStore((s) => s.timeCursor);
  const updateRegion = useStore((s) => s.updateRegion);
  const closePanel = useStore((s) => s.closePanel);
  const region = regionWith(map, place.hub);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { hub, scroll } = place;

  // Back from a page: the list is where it was left.
  const startRef = useRef(scroll);
  useLayoutEffect(() => {
    const list = scrollRef.current;
    if (!list) return;
    list.scrollTop = startRef.current;
    return () => {
      if (useStore.getState().region?.hub === hub) updateRegion({ scroll: list.scrollTop, pair: null });
    };
  }, [hub, updateRegion]);

  // Its page left the map, or the vault: a panel without a region would be an empty column.
  const gone = region === null;
  useEffect(() => {
    if (gone) closePanel();
  }, [gone, closePanel]);

  const shown = useMemo(() => pagesShown(derived, settings, null, time, map.cells), [derived, settings, time, map]);
  const links = useMemo(
    () => region && regionLinks(region, graph, (id) => map.cells.get(id)?.region, settings, shown, time),
    [region, graph, map, settings, shown, time],
  );
  const tags = useMemo(() => (region ? tellingTags(region, map.cells.keys(), derived) : []), [region, map, derived]);
  const facts = useMemo(() => {
    if (!region) return null;
    const threads = threadPages(derived.model.hot);
    const pages = region.pages.flatMap((id) => derived.pageById.get(id) ?? []);
    return {
      changed: pages.filter((p) => (calendarDaysSince(p.git.last) ?? 7) < 7).length,
      threads: pages.filter((p) => threads.has(p.id)).length,
    };
  }, [region, derived]);

  if (!region || !links || !facts) return null;
  const filtered = links.inside < links.insideTotal;
  const best = [...region.pages].sort((a, b) => graphDegree(b) - graphDegree(a));
  function graphDegree(id: string): number {
    return derived.neighbors.get(id)?.size ?? 0;
  }

  return (
    <aside className="panel" aria-label={`Region ${region.name}`}>
      <div className="panel-header">
        <div className="panel-heading">
          <span className="kicker">Region</span>
          <h2 className="region-title">{region.name}</h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost panel-close"
          onClick={closePanel}
          aria-label="Close region panel"
          title="Close (Esc)"
        >
          ×
        </button>
      </div>
      <div ref={scrollRef} className="panel-scroll">
        <div className="panel-body region-body">
          {tags.length > 0 && (
            <div className="tag-row">
              {tags.map((tag) => (
                <span key={tag} className="tag tag-plain">
                  #{tag}
                </span>
              ))}
            </div>
          )}
          <p className="region-facts">
            {plural(region.pages.length, 'page')} ·{' '}
            {filtered
              ? `${formatNumber(links.inside)} of ${plural(links.insideTotal, 'internal connection')}`
              : plural(links.insideTotal, 'internal connection')}
          </p>
          <p className="region-facts">
            {formatNumber(facts.changed)} changed in the last 7 days · {formatNumber(facts.threads)} in open threads
          </p>

          <section className="panel-section">
            <h3
              className="section-title"
              title="Bars compare the ties for the size of the two regions: page pairs divided by the square root of the product of their pages, next to the strongest tie of the map."
            >
              Connections to other regions
            </h3>
            {links.ties.length === 0 && <p className="panel-muted">None</p>}
            <ul className="region-ties">
              {links.ties.map((tie) => (
                <TieRow key={tie.region} tie={tie} map={map} place={place} />
              ))}
            </ul>
          </section>

          <section className="panel-section">
            <h3 className="section-title">Most connected pages</h3>
            <PageRows ids={best.slice(0, 5)} count={graphDegree} />
          </section>

          <details className="fold" open={place.allPages} onToggle={(e) => updateRegion({ allPages: e.currentTarget.open })}>
            <summary className="fold-head">
              <span className="section-title">All {plural(region.pages.length, 'page')}</span>
            </summary>
            <div className="fold-body">
              <PageRows ids={[...region.pages].sort()} count={graphDegree} />
            </div>
          </details>
        </div>
      </div>
    </aside>
  );
}

function PageRows({ ids, count }: { ids: string[]; count: (id: string) => number }) {
  return (
    <ul className="region-pages">
      {ids.map((id) => (
        <li key={id}>
          <PageLink id={id} />
          <span className="region-count">{plural(count(id), 'neighbour')}</span>
        </li>
      ))}
    </ul>
  );
}

function TieRow({ tie, map, place }: { tie: RegionTie; map: RegionMap; place: RegionPlace }) {
  const updateRegion = useStore((s) => s.updateRegion);
  const other = map.regions[tie.region];
  if (!other) return null;
  const hub = hubOf(other.pages);
  const open = place.tie === hub;
  const shown = place.allPairs ? tie.pairs : tie.pairs.slice(0, PAIRS_SHOWN);
  return (
    <li>
      <button
        type="button"
        className="region-tie"
        aria-expanded={open}
        onClick={() => updateRegion({ tie: open ? null : hub, pair: null, allPairs: false })}
      >
        <span className="region-tie-name">{other.name}</span>
        <span className="region-count">
          {tie.pairs.length < tie.total ? `${formatNumber(tie.pairs.length)} of ${plural(tie.total, 'pair')}` : plural(tie.total, 'pair')}
        </span>
        <span className="region-chevron" aria-hidden="true">
          ›
        </span>
        <span className="region-bar" aria-hidden="true">
          <span style={{ width: `${Math.max(2, 100 * tie.strength)}%` }} />
        </span>
      </button>
      {open && (
        <ul className="region-pairs">
          {shown.map((pair) => (
            <PairRow key={pair.ends.join()} pair={pair} />
          ))}
          {tie.pairs.length > shown.length && (
            <li>
              <button type="button" className="btn-link" onClick={() => updateRegion({ allPairs: true })}>
                Show all {tie.pairs.length}
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function PairRow({ pair }: { pair: PagePair }) {
  const updateRegion = useStore((s) => s.updateRegion);
  const how = [
    pairWording(pair),
    pair.mentions > 0 ? plural(pair.mentions, 'reference') : '',
    pair.since === null ? '' : `since ${formatDate(new Date(pair.since).toISOString())}`,
  ].filter(Boolean);
  return (
    <li
      className="region-pair"
      onMouseEnter={() => updateRegion({ pair: pair.ends })}
      onMouseLeave={() => updateRegion({ pair: null })}
      onFocus={() => updateRegion({ pair: pair.ends })}
      onBlur={() => updateRegion({ pair: null })}
    >
      <div className="region-pair-ends">
        <PageLink id={pair.ends[0]} />
        <PageLink id={pair.ends[1]} />
      </div>
      <div className="region-pair-how">{how.join(' · ')}</div>
    </li>
  );
}
