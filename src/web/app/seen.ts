import { useMemo } from 'react';
import { create } from 'zustand';
import type { Commit, Page } from '../../shared/model.ts';
import { useStore } from './store.ts';

// "Since your last visit": the newest commit the user has marked as seen, one per vault, in
// localStorage. Set by a button and never on load, or a look at the page would clear the list.

export interface SeenMark {
  hash: string;
  /** ISO date-time of that commit. */
  date: string;
}

const SEEN_KEY = 'vault-explorer.seen:';

export function loadSeen(root: string): SeenMark | null {
  try {
    const data = JSON.parse(localStorage.getItem(SEEN_KEY + root) ?? 'null') as Partial<SeenMark> | null;
    if (typeof data?.hash !== 'string' || Number.isNaN(Date.parse(data.date ?? ''))) return null;
    return { hash: data.hash, date: data.date as string };
  } catch {
    return null;
  }
}

export function saveSeen(root: string, mark: SeenMark): void {
  try {
    localStorage.setItem(SEEN_KEY + root, JSON.stringify(mark));
  } catch {
    /* storage blocked: the mark lasts as long as the view */
  }
}

/** The marks moved in this session, by vault root: every view that shows one follows it. */
const useMoved = create<Record<string, SeenMark>>(() => ({}));

/** The mark of a vault, and how to move it. */
export function useSeen(root: string): [SeenMark | null, (mark: SeenMark) => void] {
  const stored = useMemo(() => loadSeen(root), [root]);
  const moved = useMoved((s) => s[root]);
  const move = (mark: SeenMark): void => {
    saveSeen(root, mark);
    // The pages lit since the old mark are not the new ones any more.
    const { highlight, setHighlight } = useStore.getState();
    if (highlight && 'since' in highlight) setHighlight(null);
    useMoved.setState({ [root]: mark });
  };
  return [moved ?? stored, move];
}

/**
 * The commits after the mark, out of a history listed oldest first. A rebase gives the marked
 * commit another hash: its date decides then.
 */
export function commitsSince(commits: Commit[], mark: SeenMark): Commit[] {
  const at = commits.findIndex((c) => c.hash === mark.hash);
  if (at >= 0) return commits.slice(at + 1);
  const seen = Date.parse(mark.date);
  return commits.filter((c) => Date.parse(c.date) > seen);
}

/** The pages those commits created, changed or renamed, without the ones that are gone since. */
export function changedPages(commits: Commit[], pageById: ReadonlyMap<string, Page>): Page[] {
  const ids = new Set(commits.flatMap((c) => c.changes.map((ch) => ch.id)));
  return [...ids].flatMap((id) => pageById.get(id) ?? []);
}
