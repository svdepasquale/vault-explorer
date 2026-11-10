import { isViewId, type ViewId } from './store.ts';

// View + selected page in the URL hash: `#/<view>?page=<id>`.

export function parseHash(hash: string): { view: ViewId; page: string | null } {
  const m = /^#\/([a-z]+)(?:\?(.*))?$/.exec(hash);
  const view = m?.[1] && isViewId(m[1]) ? m[1] : 'graph';
  return { view, page: new URLSearchParams(m?.[2] ?? '').get('page') };
}

export function toHash(view: ViewId, page: string | null): string {
  return `#/${view}${page ? `?page=${encodeURIComponent(page)}` : ''}`;
}

/**
 * How to bring the URL in line with the app state: nothing when it already matches,
 * `replace` when it already reads as this state (no hash yet, a stray `#anchor`), so
 * normalising it adds no history entry, else `push`.
 */
export function hashUpdate(hash: string, view: ViewId, page: string | null): { mode: 'push' | 'replace'; hash: string } | null {
  const next = toHash(view, page);
  if (hash === next) return null;
  const shown = parseHash(hash);
  return { mode: shown.view === view && shown.page === page ? 'replace' : 'push', hash: next };
}
