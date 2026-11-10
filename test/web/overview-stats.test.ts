import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { computeStats } from '../../src/web/views/overview/stats.ts';
import { relation, webModel, webPage } from './model.ts';

describe('longest untouched', () => {
  it('counts days as the stale check does, from frontmatter updated only', () => {
    const model = webModel({
      // 23:30 UTC is already the next day in zones east of UTC: the age must not depend on it.
      generatedAt: '2026-11-09T23:30:00Z',
      pages: [
        webPage('entities/edge', { status: 'active', updated: '2026-09-10' }),
        webPage('entities/stale', { status: 'active', updated: '2026-08-01' }),
        webPage('entities/undated', { status: 'active', git: { first: null, last: '2026-01-01T00:00:00Z', commits: [] } }),
      ],
      health: [{ check: 'stale', severity: 'info', page: 'entities/stale', message: 'stale' }],
    });
    const rows = computeStats(derive(model)).untouched.map((m) => [m.page.id, m.value, m.flagged]);
    expect(rows).toEqual([
      ['entities/stale', 100, true],
      ['entities/edge', 60, false],
    ]);
  });
});

describe('relation counts', () => {
  it('keeps predicates outside the schema out of the complete ones', () => {
    const model = webModel({
      pages: [webPage('entities/a'), webPage('entities/b')],
      relations: [
        relation('entities/a', 'part_of', 'entities/b', null),
        relation('entities/a', 'hostd_on', 'entities/b', null, { known: false, hasInverse: false }),
      ],
    });
    const stats = computeStats(derive(model));
    expect(stats.noInverse).toBe(1);
    expect(stats.unknownPredicates).toBe(1);
  });
});
