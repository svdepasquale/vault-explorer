import { describe, expect, it } from 'vitest';
import type { HealthCheck, HealthIssue, Severity } from '../../src/shared/model.ts';
import { healthState, longestUntouched, neverRecalled } from '../../src/web/views/health/issues.ts';
import { webPage } from './model.ts';

const issue = (check: HealthCheck, severity: Severity): HealthIssue => ({ check, severity, page: null, message: check });

describe('state sentence', () => {
  it('raises no alarm for information', () => {
    const state = healthState([issue('stale', 'info'), issue('oversized', 'info'), issue('oversized', 'info')]);
    expect(state.title).toBe('No errors or warnings');
    expect(state.detail).toBe('1 stale page · 2 large pages for review');
  });

  it('counts errors and warnings in the title', () => {
    const state = healthState([issue('link-unresolved', 'error'), issue('orphan', 'warning'), issue('link-ambiguous', 'info')]);
    expect(state.title).toBe('1 error and 1 warning');
    expect(state.detail).toBe('1 other note');
    expect(healthState([]).detail).toBe('Nothing else to review');
  });
});

describe('never recalled', () => {
  it('lists the indexed content pages with no pointer in the window', () => {
    const pages = [
      webPage('entities/c'),
      webPage('entities/pointed'),
      webPage('entities/b'),
      webPage('entities/archived', { indexed: false }),
      webPage('index', { kind: 'nav' }),
    ];
    const usage = { since: '2026-06-01T10:00:00', days: 30, prompts: 1, pages: { 'entities/pointed': 1 } };
    expect(neverRecalled(pages, usage).map((p) => p.id)).toEqual(['entities/b', 'entities/c']);
  });
});

describe('longest untouched', () => {
  it('counts days as the stale check does, from frontmatter updated only', () => {
    const pages = [
      webPage('entities/edge', { status: 'active', updated: '2026-09-10' }),
      webPage('entities/stale', { status: 'active', updated: '2026-08-01' }),
      webPage('entities/undated', { status: 'active', git: { first: null, last: '2026-01-01T00:00:00Z', commits: [] } }),
      webPage('entities/archived', { status: 'active', updated: '2026-01-01', indexed: false }),
    ];
    // 23:30 UTC is already the next day in zones east of UTC: the age must not depend on it.
    expect(longestUntouched(pages, '2026-11-09T23:30:00Z').map((m) => [m.page.id, m.days])).toEqual([
      ['entities/stale', 100],
      ['entities/edge', 60],
    ]);
  });
});
