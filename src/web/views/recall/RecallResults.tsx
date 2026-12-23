import { Fragment, type MouseEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KIND_LABELS, type RecallCandidate } from '../../../shared/model.ts';
import { createResolver } from '../../../shared/resolve.ts';
import { useDerived } from '../../app/derived.ts';
import { formatNumber, plural } from '../../app/format.ts';
import { createRenderer } from '../../app/markdown-render.ts';
import { handToGraph, hiddenOnGraph, useStore } from '../../app/store.ts';
import { PageLink } from '../../components/PageLink.tsx';
import { excerptOf, formatBm25, formatScore, graphRanks, readStrategy, type StrategyInfo } from './reading.ts';
import { CLAUDE_TOP, type RecallRun, useRecall } from './recallStore.ts';
import { useSections } from './sections.ts';

type Resolver = ReturnType<typeof createResolver>;

/** Delegated clicks for the links inside rendered Markdown, as the page panel handles them. */
function followLink(e: MouseEvent<HTMLElement>): void {
  const link = (e.target as HTMLElement).closest('a');
  if (!link) return;
  const page = link.matches('.wikilink[data-page]') ? link.getAttribute('data-page') : null;
  if (!page && /^(https?|mailto):/i.test(link.getAttribute('href') ?? '')) return;
  e.preventDefault();
  if (page) useStore.getState().select(page);
}

/** Four lines of the passage; the last one fades only when more follows. */
function Excerpt({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger to measure again
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [html]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: delegated clicks for the focusable anchors inside
    <div
      ref={ref}
      className={`recall-excerpt markdown${clipped ? ' is-clipped' : ''}`}
      onClick={followLink}
      // Safe: markdown-it runs with html:false, so page text is escaped before it reaches the DOM.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: markdown-it output with html:false (escaped)
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

interface ResultProps {
  candidate: RecallCandidate;
  rank: number;
  section: string | null;
  strategy: StrategyInfo;
  resolver: Resolver;
  known: boolean;
}

function Result({ candidate, rank, section, strategy, resolver, known }: ResultProps) {
  const [scores, setScores] = useState(false);
  const scoresId = useId();
  const selected = useStore((s) => s.selected);
  const { pageId, line, score, bm25, chunkId, snippet } = candidate;

  const md = useMemo(() => createRenderer((raw) => resolver(raw, pageId ?? '').id), [resolver, pageId]);
  const html = useMemo(() => md.render(excerptOf(snippet, section)), [md, snippet, section]);
  const heading = useMemo(() => (section === null ? null : md.renderInline(section)), [md, section]);

  const open = (): void => {
    if (!pageId) return;
    const state = useStore.getState();
    if (line === null) state.select(pageId);
    else state.openPassage(pageId, line);
  };

  return (
    <li className={`recall-row${pageId !== null && pageId === selected ? ' is-selected' : ''}`}>
      <span className="recall-rank">
        <span className="recall-sr">Rank </span>
        {rank}
      </span>
      <div className="recall-body">
        {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: delegated clicks for the focusable anchors inside */}
        <div className="recall-row-head" onClick={followLink}>
          {pageId ? <PageLink id={pageId} /> : <span className="recall-path">{candidate.path || 'unknown page'}</span>}
          {/* Safe: markdown-it runs with html:false, so page text is escaped before it reaches the DOM. */}
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: markdown-it output with html:false (escaped) */}
          {heading !== null && <span className="recall-section markdown" dangerouslySetInnerHTML={{ __html: heading }} />}
          {pageId && !known && (
            <span
              className="recall-missing"
              title="This page is not in the vault any more: the retrieval index predates a rename or a deletion. Refresh the index."
            >
              <span className="recall-warning-icon" aria-hidden="true">
                !
              </span>
              not in the vault
            </span>
          )}
        </div>
        {snippet.trim() && <Excerpt html={html} />}
        <div className="recall-actions">
          {pageId && known && (
            <button type="button" className="btn btn-small" onClick={open}>
              Open passage
            </button>
          )}
          <button
            type="button"
            className="recall-scores-toggle"
            aria-expanded={scores}
            aria-controls={scores ? scoresId : undefined}
            onClick={() => setScores(!scores)}
          >
            Scores
          </button>
        </div>
        {scores && (
          <dl className="recall-scores" id={scoresId}>
            <div>
              <dt>Chunk</dt>
              <dd className="recall-chunk">{chunkId ?? '—'}</dd>
            </div>
            {strategy.scoreMode !== 'none' && (
              <div>
                <dt>{strategy.scoreMode === 'fused' ? 'Rerank z' : 'Cosine'}</dt>
                <dd>{score === null ? '—' : formatScore(score, strategy.scoreMode)}</dd>
              </div>
            )}
            <div>
              <dt>BM25</dt>
              <dd>{bm25 === null ? '—' : formatBm25(bm25)}</dd>
            </div>
          </dl>
        )}
      </div>
    </li>
  );
}

/** The ranked passages of one run, with the hand-off to the map. */
export function RecallResults({ run, stale }: { run: RecallRun; stale: boolean }) {
  const derived = useDerived();
  const graph = useStore((s) => s.graph);
  const edited = useRecall((s) => s.draft.trim() !== run.query);
  const resolver = useMemo(() => createResolver(derived?.model.pages.map((p) => p.id) ?? []), [derived]);
  const candidates = useMemo(() => run.response?.candidates ?? [], [run.response]);
  const known = derived?.pageById ?? new Map<string, never>();
  const sections = useSections(run.id, candidates, known);
  const response = run.response;
  if (!derived || !response) return null;

  const strategy = readStrategy(response.strategy, candidates);
  const ranks = graphRanks(candidates, derived.pageById);
  const rankedIds = Object.keys(ranks);
  const pageCount = new Set(candidates.map((c) => c.pageId ?? c.path)).size;
  const hidden = rankedIds.flatMap((id) => {
    const page = derived.pageById.get(id);
    return page && hiddenOnGraph(page, graph) ? [page] : [];
  });
  const hiddenWhy = [...new Set(hidden.map((p) => (graph.hiddenKinds.includes(p.kind) ? KIND_LABELS[p.kind] : 'archived')))];

  const showOnMap = (): void => {
    // The hand-over clears any highlight: it goes first.
    handToGraph({ dimension: 'map', ...(graph.colorBy === 'emphasis' ? { colorBy: 'kind' } : {}) });
    useStore.getState().setHighlight({ query: run.query, ranks });
  };

  return (
    <section className={`view-section${stale ? ' recall-stale' : ''}`} aria-busy={stale || undefined} aria-label="Recall results">
      <header className="recall-results-head">
        <h2 className="section-title" title={`“${run.query}”`}>
          {plural(candidates.length, 'passage')} · {plural(pageCount, 'page')}
        </h2>
        <span className="section-note" title={strategy.raw ?? undefined}>
          {/* The field above has moved on to another question. */}
          {edited && `for “${run.query}” · `}
          {candidates.length > 0 && `${strategy.label} · `}
          {formatNumber(response.elapsedMs)} ms
        </span>
        <button type="button" className="btn btn-small recall-map" onClick={showOnMap} disabled={rankedIds.length === 0}>
          Show on map
        </button>
      </header>

      {candidates.length > 0 && strategy.kind === 'degraded' && (
        <p className="recall-note">
          <span className="recall-warning-icon" aria-hidden="true">
            !
          </span>
          The rerank did not run: {strategy.reason}. These passages are in keyword (BM25) order.
        </p>
      )}
      {hidden.length > 0 && (
        <p className="recall-note">
          {hidden.length === 1 ? '1 of these pages is' : `${hidden.length} of these pages are`} hidden on the map by its filters (
          {hiddenWhy.join(', ')}); turn them back on in the legend or the controls.
        </p>
      )}

      {candidates.length === 0 ? (
        <p className="recall-empty">No passage matched: BM25 found no candidate for these words. Try other terms, in English.</p>
      ) : (
        <ol className="recall-list card">
          {candidates.map((c, i) => (
            <Fragment key={`${run.id}:${c.chunkId ?? c.path}`}>
              {i === CLAUDE_TOP && <li className="recall-cut">Claude reads up to here</li>}
              <Result
                candidate={c}
                rank={i + 1}
                section={sections[i] ?? null}
                strategy={strategy}
                resolver={resolver}
                known={c.pageId !== null && derived.pageById.has(c.pageId)}
              />
            </Fragment>
          ))}
        </ol>
      )}
    </section>
  );
}
