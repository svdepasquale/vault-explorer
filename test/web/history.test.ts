import { describe, expect, it } from 'vitest';
import type { Commit } from '../../src/shared/model.ts';
import { pageChanges } from '../../src/web/app/derived.ts';

const commit = (hash: string, changes: Commit['changes']): Commit => ({ hash, date: '2026-01-01T00:00:00Z', subject: hash, changes });

describe('pageChanges', () => {
  it('follows the page back through a rename', () => {
    // Newest first: c3 edits c, c2 renames b → c, c1 modifies a and adds b.
    const commits = [
      commit('c3', [{ status: 'M', id: 'entities/c' }]),
      commit('c2', [{ status: 'R', id: 'entities/c', from: 'entities/b' }]),
      commit('c1', [
        { status: 'M', id: 'entities/a' },
        { status: 'A', id: 'entities/b' },
      ]),
    ];
    expect(pageChanges(commits, 'entities/c').map((ch) => ch?.status)).toEqual(['M', 'R', 'A']);
  });

  it("never borrows another page's change", () => {
    const commits = [commit('c1', [{ status: 'D', id: 'entities/a' }])];
    expect(pageChanges(commits, 'entities/b')).toEqual([undefined]);
  });
});
