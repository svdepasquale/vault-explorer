import { describe, expect, it, vi } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { activityBuckets, buildTimeline, dayStart } from '../../src/web/views/timeline/data.ts';
import { webModel, webPage } from './model.ts';

// The timeline counts local calendar days, so it runs in a zone with DST: the two
// switches make a day step 23 or 25 hours long. The zone is pinned before this
// module's imports run, and only because vitest gives each file its own process
// (the forks pool); under a threads pool the change would be ignored.
vi.hoisted(() => {
  (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.TZ = 'Europe/Rome';
});

// 28 Mar 2026 and 26 Oct 2026 bracket the two EU DST switches; the range ends on 2 Nov 2026.
const FIRST = '2026-03-28T10:00:00+01:00';
const LAST = '2026-10-26T10:00:00+01:00';
const NOW = Date.parse('2026-11-02T12:00:00+01:00');

function timeline() {
  const model = webModel({
    commits: [
      { hash: 'a', date: FIRST, subject: 's', changes: [{ status: 'A', id: 'entities/a' }] },
      { hash: 'b', date: LAST, subject: 's', changes: [{ status: 'A', id: 'entities/b' }] },
    ],
    pages: [
      webPage('entities/a', { git: { first: FIRST, last: FIRST, commits: [0] } }),
      webPage('entities/b', { git: { first: LAST, last: LAST, commits: [1] } }),
    ],
    ghosts: [{ id: 'entities/g', created: '2026-05-01T10:00:00+02:00', deleted: '2026-07-01T10:00:00+02:00', commits: [0] }],
    links: [],
  });
  const data = buildTimeline(derive(model), NOW);
  if (!data) throw new Error('expected a timeline');
  return data;
}

describe('calendar cells', () => {
  it('keeps one cell per local day across both DST switches', () => {
    const data = timeline();
    // The pin is in effect: Rome is UTC+1 before the March switch and UTC+2 in summer.
    expect(new Date(dayStart('2026-06-01')).getTimezoneOffset()).toBe(-120);
    expect(new Date(dayStart('2026-03-28')).getTimezoneOffset()).toBe(-60);
    expect(data.days[0]?.key).toBe('2026-03-28');
    expect(data.todayKey).toBe('2026-11-02');
    expect(data.days.length).toBe(220);
    expect(data.stats.totalDays).toBe(220);
    expect(data.days.map((d) => d.key)).toEqual([...new Set(data.days.map((d) => d.key))]);
    expect(data.days.every((d) => d.time === dayStart(d.key))).toBe(true);
  });

  it('puts each day in a Monday-first column without doubling a weekday', () => {
    const data = timeline();
    const perWeek = new Map<number, number[]>();
    for (const cell of data.days) {
      perWeek.set(cell.week, [...(perWeek.get(cell.week) ?? []), cell.dow]);
    }
    for (const [week, dows] of perWeek) {
      expect(new Set(dows).size, `week ${week} holds ${dows.join(',')}`).toBe(dows.length);
      expect(Math.max(...dows) - Math.min(...dows)).toBe(dows.length - 1);
    }
    expect(data.weeks).toBe(33);
    expect(data.days.every((d) => d.week >= 0 && d.week < data.weeks)).toBe(true);
  });
});

describe('month labels', () => {
  /** [column, label] pairs of a calendar whose first commit is on `day`, left to right. */
  const labelsFrom = (day: string, now = NOW): [number, string][] => {
    const commits = [{ hash: 'a', date: `${day}T10:00:00+02:00`, subject: 's', changes: [] }];
    const data = buildTimeline(derive(webModel({ commits })), now);
    return [...(data?.monthLabels ?? [])].sort((a, b) => a[0] - b[0]);
  };

  // The next month starts three to five columns away, and a column can be 11 px wide:
  // a label with its year ("Aug 2026", over 50 px) would run into the next one.
  it.each([
    ['2026-07-07', 'Jul', 3],
    ['2026-07-02', 'Jul', 4],
    ['2026-08-02', 'Aug', 5],
  ])('names the first column without the year when a month boundary follows (from %s)', (day, first, nextColumn) => {
    const labels = labelsFrom(day);
    expect(labels[0]).toEqual([0, first]);
    expect(labels[1]?.[0]).toBe(nextColumn);
  });

  it('leaves the first column to a boundary one or two columns away', () => {
    expect(labelsFrom('2026-07-14')[0]).toEqual([2, 'Aug']);
  });

  it('keeps the year on the only label of a calendar inside one month', () => {
    expect(labelsFrom('2026-10-06', Date.parse('2026-10-20T12:00:00+02:00'))).toEqual([[0, 'Oct 2026']]);
  });
});

describe('growth', () => {
  it('counts a ghost while it is alive and drops it after its deletion', () => {
    const data = timeline();
    expect(data.stats.pagesCreated).toBe(3);
    expect(data.stats.pagesDeleted).toBe(1);
    expect(data.stats.pagesNow).toBe(2);
    expect(data.growth.find((g) => g.key === '2026-04-30')?.total).toBe(1);
    expect(data.growth.find((g) => g.key === '2026-06-01')?.total).toBe(2);
    expect(data.growth.find((g) => g.key === '2026-11-02')?.total).toBe(2);
    expect(data.growth.at(-1)?.total).toBe(2);
  });

  it('groups a deleted page by its folder, since no frontmatter is left', () => {
    const ghost = timeline().lifelines.find((l) => l.id === 'entities/g');
    expect(ghost?.deleted).toBe(true);
    expect(ghost?.group).toBe('entity');
    expect(ghost?.kind).toBeNull();
  });
});

describe('activity buckets', () => {
  it('spreads the lower bounds log-wise up to the busiest day', () => {
    expect(activityBuckets(40)).toEqual([1, 2, 4, 9, 20]);
    expect(activityBuckets(1)).toEqual([1]);
  });
});
