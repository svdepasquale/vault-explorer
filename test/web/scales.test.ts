import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Commit } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { ageLevel, levelOf } from '../../src/web/app/scales.ts';
import { webModel, webPage } from './model.ts';

const commit = (date: string): Commit => ({ hash: date, date, subject: 's', changes: [] });

describe('the levels of a page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 5, 30, 15) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('puts each age in the level its label names', () => {
    expect([0, 6, 7, 29, 30, 89, 90, 10_000].map(ageLevel)).toEqual([3, 3, 2, 2, 1, 1, 0, 0]);
  });

  it('counts the commits of the last 30 days, today included', () => {
    const local = (month: number, day: number, hour: number): string => new Date(2026, month - 1, day, hour).toISOString();
    const commits = [commit(local(5, 31, 23)), commit(local(6, 1, 0)), commit(local(6, 20, 9)), commit(local(6, 30, 14))];
    const page = webPage('entities/a', { git: { first: null, last: null, commits: [0, 1, 2, 3] } });
    const derived = derive(webModel({ pages: [page], commits }));
    expect(derived.recentCommits(page)).toBe(3);
    expect(levelOf('activity', page, derived, null)).toBe(2);
  });

  it('knows a page never pointed to from one without a date', () => {
    const page = webPage('entities/a');
    const derived = derive(webModel({ pages: [page] }));
    const usage = { since: null, days: 30, prompts: 12, pages: { 'entities/b': 12 } };
    expect(levelOf('recalled', page, derived, usage)).toBe(0);
    expect(levelOf('recalled', webPage('entities/b'), derived, usage)).toBe(3);
    expect(levelOf('age', page, derived, usage)).toBeNull();
  });
});
