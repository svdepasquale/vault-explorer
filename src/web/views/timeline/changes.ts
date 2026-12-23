import type { ChangeStatus, Commit, Page, PageKind } from '../../../shared/model.ts';
import { shortLabel } from '../../app/format.ts';
import { groupOfPath } from './data.ts';

// Commits grouped by page: each page once per interval, whatever it was called at the time.

/** One change of a commit, under the name its page ended up with. */
export interface Touch {
  id: string;
  /** The id at the time of the commit. */
  was: string;
  status: ChangeStatus;
  from?: string;
}

/** Per commit of a history listed oldest first: its changes, with renames followed forwards. */
export function followRenames(commits: readonly Commit[]): Touch[][] {
  // Read newest first: the name a page had at this point of the history → the name it has at the end.
  const later = new Map<string, string>();
  const touches: Touch[][] = new Array(commits.length);
  for (let i = commits.length - 1; i >= 0; i--) {
    const changes = commits[i]?.changes ?? [];
    const found = changes.map((ch): Touch => {
      // A deletion ends a page: a later one under the same name, renamed since, is another.
      const id = ch.status === 'D' ? ch.id : (later.get(ch.id) ?? ch.id);
      return { id, was: ch.id, status: ch.status, ...(ch.from ? { from: ch.from } : {}) };
    });
    touches[i] = found;
    // Before this commit neither a deleted name nor a rename's target stood for what it does after.
    for (const t of found) if (t.status === 'D' || t.status === 'R') later.delete(t.was);
    for (const t of found) if (t.status === 'R' && t.from) later.set(t.from, t.id);
  }
  return touches;
}

/** The subject without the `<page>: ` in front, when that only repeats the row's own name. */
export function subjectWithout(subject: string, ...names: string[]): string {
  const name = names.find((n) => subject.startsWith(`${n}: `));
  const rest = name ? subject.slice(name.length + 2).trim() : '';
  return rest || subject;
}

export interface PageChange {
  commit: Commit;
  time: number;
  status: ChangeStatus;
  subject: string;
}

export interface PageRow {
  /** The page's id, or the last one it had. */
  id: string;
  name: string;
  kind: PageKind;
  /** False once the page is gone from the vault: there is nothing to open. */
  live: boolean;
  /** The interval's commits that touched the page, newest first. */
  changes: PageChange[];
  created: boolean;
  deleted: boolean;
  /** What the page was called before its first rename in the interval. */
  renamedFrom: string | null;
}

/** The kind of a page that is gone, read from its folder. */
function goneKind(id: string): PageKind {
  const group = groupOfPath(id);
  return group === 'other' ? 'meta' : group;
}

/** The pages touched by the commits at `indices`, each once, the last changed first. */
export function groupPages(
  commits: readonly Commit[],
  touches: readonly Touch[][],
  indices: readonly number[],
  pageById: ReadonlyMap<string, Page>,
): PageRow[] {
  // Author dates can be out of the history's order.
  const newest = indices.map((i) => ({ i, time: Date.parse(commits[i]?.date ?? '') })).sort((a, b) => b.time - a.time || b.i - a.i);
  const rows = new Map<string, PageRow>();
  for (const { i, time } of newest) {
    const commit = commits[i];
    if (!commit) continue;
    for (const touch of touches[i] ?? []) {
      let row = rows.get(touch.id);
      if (!row) {
        const page = pageById.get(touch.id);
        row = {
          id: touch.id,
          name: shortLabel(touch.id),
          kind: page?.kind ?? goneKind(touch.id),
          live: page !== undefined,
          changes: [],
          created: false,
          deleted: false,
          renamedFrom: null,
        };
        rows.set(touch.id, row);
      }
      if (touch.status === 'A') row.created = true;
      if (touch.status === 'D' && !row.live) row.deleted = true;
      if (touch.status === 'R' && touch.from) row.renamedFrom = shortLabel(touch.from);
      const subject = subjectWithout(commit.subject, row.name, shortLabel(touch.was));
      const previous = row.changes.at(-1);
      if (previous?.commit !== commit) row.changes.push({ commit, time, status: touch.status, subject });
      else if (previous.status === 'M') previous.status = touch.status;
    }
  }
  return [...rows.values()];
}

export interface Totals {
  pages: number;
  created: number;
  deleted: number;
}

export function totals(rows: readonly PageRow[]): Totals {
  return { pages: rows.length, created: rows.filter((r) => r.created).length, deleted: rows.filter((r) => r.deleted).length };
}
