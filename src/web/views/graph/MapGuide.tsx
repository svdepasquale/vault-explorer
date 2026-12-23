import type { Page } from '../../../shared/model.ts';
import type { Derived } from '../../app/derived.ts';
import { plural } from '../../app/format.ts';
import { PageLink } from '../../components/PageLink.tsx';
import type { RegionMap } from './regions.ts';

/** Why a page of the vault is not on the map. */
function reasonFor(page: Page): string {
  if (page.kind === 'nav') return 'Indexes and caches';
  if (page.kind === 'fold') return 'Rollups of the old log';
  return page.indexed ? 'Not linked to any page of the map' : 'Kept out of the index (archived)';
}

/** How to read the map, and what is not on it. */
export function MapGuide({ map, derived, onClose }: { map: RegionMap; derived: Derived; onClose: () => void }) {
  const outside = new Map<string, Page[]>();
  for (const page of derived.model.pages)
    if (!map.cells.has(page.id)) outside.set(reasonFor(page), [...(outside.get(reasonFor(page)) ?? []), page]);
  const missing = [...outside.values()].reduce((n, pages) => n + pages.length, 0);
  return (
    <>
      <div className="card-header">
        <span className="graph-controls-title">How to read the map</span>
        <button type="button" className="btn-link" onClick={onClose}>
          Close
        </button>
      </div>
      <ul className="guide-list">
        <li>One cell for each page. The larger its dot, the more pages link to it.</li>
        <li>A region is a group of pages that link to each other, named after its most connected one.</li>
        <li>Regions with many links between them are usually close.</li>
        <li>Two cells side by side are not always linked: select a page to see its links.</li>
        <li>The area of a region is about in proportion to its pages.</li>
        <li>The map keeps its shape as the vault changes. Redraw computes it again from today’s links.</li>
      </ul>
      {missing > 0 && (
        <details className="fold">
          <summary className="fold-head">{plural(missing, 'page')} outside this map</summary>
          <div className="fold-body">
            {[...outside].map(([reason, pages]) => (
              <div key={reason} className="guide-reason">
                <span className="section-note">{reason}</span>
                <div className="link-cloud">
                  {pages.map((p) => (
                    <PageLink key={p.id} id={p.id} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
