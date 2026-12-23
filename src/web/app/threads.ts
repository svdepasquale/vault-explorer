import type { HotItem, HotSection, HotSummary } from '../../shared/model.ts';

/** The section of hot.md that lists what is still pending. */
export function openThreads(hot: HotSummary | null): HotSection | null {
  return hot?.sections.find((s) => s.title.toLowerCase().startsWith('open threads')) ?? null;
}

/** The pages the open threads link to, each with the items that name it, in the file's order. */
export function threadPages(hot: HotSummary | null): Map<string, HotItem[]> {
  const pages = new Map<string, HotItem[]>();
  for (const item of openThreads(hot)?.items ?? []) for (const id of new Set(item.links)) pages.set(id, [...(pages.get(id) ?? []), item]);
  return pages;
}
