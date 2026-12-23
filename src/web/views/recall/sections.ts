import { useEffect, useState } from 'react';
import type { PageContentResponse, RecallCandidate } from '../../../shared/model.ts';
import { api } from '../../app/api.ts';
import { sectionAt } from '../../app/passages.ts';

// The pages of the latest run shown: each is fetched once for it, also across view switches.
let cachedRun = -1;
const cache = new Map<string, Promise<PageContentResponse>>();

/** For each candidate, the section its passage stands under; null while unknown or when there is none. */
export function useSections(runId: number, candidates: readonly RecallCandidate[], known: ReadonlyMap<string, unknown>): (string | null)[] {
  const [pages, setPages] = useState<ReadonlyMap<string, PageContentResponse>>(new Map());

  useEffect(() => {
    let alive = true;
    if (cachedRun !== runId) {
      cachedRun = runId;
      cache.clear();
    }
    for (const { pageId, line } of candidates) {
      if (!pageId || line === null || !known.has(pageId)) continue;
      let request = cache.get(pageId);
      if (!request) {
        request = api.page(pageId);
        cache.set(pageId, request);
      }
      // A page that cannot be read leaves its results without a section.
      request.then(
        (page) => alive && setPages((before) => new Map(before).set(pageId, page)),
        () => {},
      );
    }
    return () => {
      alive = false;
    };
  }, [runId, candidates, known]);

  return candidates.map(({ pageId, line }) => {
    const page = pageId ? pages.get(pageId) : undefined;
    return page && line !== null ? sectionAt(page, line) : null;
  });
}
