import { describe, expect, it } from 'vitest';
import type { Commit, CommitChange } from '../../src/shared/model.ts';
import { followRenames, groupPages, subjectWithout, totals } from '../../src/web/views/timeline/changes.ts';
import { type Lifeline, searchLifelines } from '../../src/web/views/timeline/data.ts';
import { webPage } from './model.ts';

const commit = (day: number, changes: CommitChange[], subject = `day ${day}`): Commit => ({
  hash: `c${day}`,
  date: `2026-03-0${day}T10:00:00+01:00`,
  subject,
  changes,
});

const change = (status: CommitChange['status'], id: string, from?: string): CommitChange => ({ status, id, ...(from ? { from } : {}) });

function group(commits: Commit[], live: string[], indices = commits.map((_, i) => i)) {
  const pageById = new Map(live.map((id) => [id, webPage(id)]));
  return groupPages(commits, followRenames(commits), indices, pageById);
}

describe('groupPages', () => {
  it('lists each page once, the last changed first, with its commits newest first', () => {
    const commits = [
      commit(1, [change('A', 'entities/a'), change('M', 'entities/b')]),
      commit(2, [change('M', 'entities/b')]),
      commit(3, [change('M', 'entities/a')]),
    ];
    const rows = group(commits, ['entities/a', 'entities/b']);
    expect(rows.map((r) => [r.id, r.changes.map((c) => c.commit.hash), r.created])).toEqual([
      ['entities/a', ['c3', 'c1'], true],
      ['entities/b', ['c2', 'c1'], false],
    ]);
  });

  it('orders by date, not by place in the history', () => {
    const commits = [commit(3, [change('M', 'entities/a')]), commit(2, [change('M', 'entities/b')])];
    expect(group(commits, []).map((r) => r.id)).toEqual(['entities/a', 'entities/b']);
  });

  it('keeps a renamed page in one row, under the name it has now', () => {
    const commits = [
      commit(1, [change('A', 'entities/old')]),
      commit(2, [change('R', 'entities/mid', 'entities/old')]),
      commit(3, [change('R', 'entities/new', 'entities/mid')]),
    ];
    const rows = group(commits, ['entities/new']);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'entities/new', live: true, created: true, renamedFrom: 'old', deleted: false });
    // The same page when the interval ends before the rename.
    expect(group(commits, ['entities/new'], [0])[0]?.id).toBe('entities/new');
  });

  it('does not mix a page with a later one that took its old name', () => {
    const commits = [
      commit(1, [change('M', 'entities/a')]),
      commit(2, [change('R', 'entities/b', 'entities/a')]),
      commit(3, [change('A', 'entities/a')]),
    ];
    const rows = group(commits, ['entities/a', 'entities/b']);
    expect(rows.map((r) => [r.id, r.changes.length])).toEqual([
      ['entities/a', 1],
      ['entities/b', 2],
    ]);
  });

  it('keeps a deleted page, apart from a namesake that was renamed later', () => {
    const commits = [
      commit(1, [change('M', 'entities/a')]),
      commit(2, [change('D', 'entities/a')]),
      commit(3, [change('A', 'entities/a')]),
      commit(4, [change('R', 'entities/b', 'entities/a')]),
    ];
    const rows = group(commits, ['entities/b']);
    expect(rows.map((r) => [r.id, r.live, r.deleted, r.changes.length])).toEqual([
      ['entities/b', true, false, 2],
      ['entities/a', false, true, 2],
    ]);
  });

  it('counts pages, creations and deletions', () => {
    const commits = [
      commit(1, [change('A', 'entities/a'), change('A', 'runbooks/gone')]),
      commit(2, [change('D', 'runbooks/gone'), change('M', 'entities/b')]),
    ];
    const rows = group(commits, ['entities/a', 'entities/b']);
    expect(totals(rows)).toEqual({ pages: 3, created: 2, deleted: 1 });
    expect(rows.find((r) => r.id === 'runbooks/gone')?.kind).toBe('runbook');
  });
});

describe('subjects', () => {
  it('drops the page name in front only when it is exactly that', () => {
    expect(subjectWithout('alpha: moved', 'alpha')).toBe('moved');
    expect(subjectWithout('alpha-two: moved', 'alpha')).toBe('alpha-two: moved');
    expect(subjectWithout('Alpha: moved', 'alpha')).toBe('Alpha: moved');
    expect(subjectWithout('alpha, beta: moved', 'alpha')).toBe('alpha, beta: moved');
    expect(subjectWithout('alpha: ', 'alpha')).toBe('alpha: ');
  });

  it('takes the name the page had at the time too', () => {
    const commits = [
      commit(1, [change('M', 'entities/old')], 'old: first'),
      commit(2, [change('R', 'entities/new', 'entities/old')], 'new: second'),
    ];
    expect(group(commits, ['entities/new'])[0]?.changes.map((c) => c.subject)).toEqual(['second', 'first']);
  });
});

describe('searchLifelines', () => {
  const row = (id: string, title: string | null): Lifeline => ({
    id,
    label: id,
    title,
    group: 'entity',
    kind: 'entity',
    born: 0,
    end: 0,
    deleted: false,
    commits: 1,
  });
  const rows = [row('entities/alpha', null), row('entities/beta', 'The Second')];

  it('matches the id or the title in any case, and everything when empty', () => {
    expect(searchLifelines(rows, ' ALP ').map((r) => r.id)).toEqual(['entities/alpha']);
    expect(searchLifelines(rows, 'second').map((r) => r.id)).toEqual(['entities/beta']);
    expect(searchLifelines(rows, '')).toHaveLength(2);
  });
});
