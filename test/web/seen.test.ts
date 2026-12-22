import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Commit, CommitChange, Page } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { PALETTES } from '../../src/web/app/palette.ts';
import { changedPages, commitsSince, loadSeen, saveSeen } from '../../src/web/app/seen.ts';
import { DEFAULT_GRAPH, type GraphSettings, hiddenOnGraph } from '../../src/web/app/store.ts';
import { buildGraph } from '../../src/web/views/graph/build.ts';
import { computeVisible, edgeColor, type LitPages, litPages, nodeLook, withHover } from '../../src/web/views/graph/style.ts';
import { SinceVisit } from '../../src/web/views/timeline/SinceVisit.tsx';
import { link, webModel, webPage } from './model.ts';

const commit = (day: number, changes: CommitChange[] = []): Commit => ({
  hash: `c${day}`,
  date: `2026-03-0${day}T10:00:00+01:00`,
  subject: `day ${day}`,
  changes,
});
const history = [commit(1), commit(2), commit(3), commit(4)];
const hashes = (commits: Commit[]) => commits.map((c) => c.hash);

describe('commitsSince', () => {
  it('takes what comes after the marked commit, whatever the dates', () => {
    // An author date can be older than the commit before it.
    const late = [commit(1), commit(3), commit(2)];
    expect(hashes(commitsSince(late, { hash: 'c3', date: '2026-03-03T10:00:00+01:00' }))).toEqual(['c2']);
    expect(commitsSince(history, { hash: 'c4', date: '2026-03-04T10:00:00+01:00' })).toEqual([]);
  });

  it('falls back to the date when the marked commit is no longer in the history', () => {
    // The same instant as c2, written in another zone.
    expect(hashes(commitsSince(history, { hash: 'rebased', date: '2026-03-02T09:00:00Z' }))).toEqual(['c3', 'c4']);
  });
});

describe('changedPages', () => {
  it('lists the pages by the name they have now, without the deleted ones', () => {
    const pageById = new Map([webPage('entities/new'), webPage('entities/kept')].map((p) => [p.id, p]));
    const commits = [
      commit(1, [
        { status: 'M', id: 'entities/old' },
        { status: 'A', id: 'entities/brief' },
        { status: 'M', id: 'entities/kept' },
      ]),
      commit(2, [
        { status: 'R', id: 'entities/new', from: 'entities/old' },
        { status: 'D', id: 'entities/brief' },
        { status: 'M', id: 'entities/kept' },
      ]),
    ];
    const ids = changedPages(commits, pageById).map((p) => p.id);
    expect(ids.sort()).toEqual(['entities/kept', 'entities/new']);
  });
});

describe('the stored mark', () => {
  const mark = { hash: 'c1', date: '2026-03-01T10:00:00+01:00' };
  let items: Map<string, string>;
  beforeEach(() => {
    items = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => items.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is kept per vault', () => {
    saveSeen('/one', mark);
    expect(loadSeen('/one')).toEqual(mark);
    expect(loadSeen('/two')).toBeNull();
  });

  it('is ignored when it cannot be read', () => {
    saveSeen('/one', mark);
    const key = [...items.keys()][0] as string;
    for (const bad of ['{', '[]', '"c1"', '{"hash":"c1"}', '{"hash":"c1","date":"soon"}']) {
      items.set(key, bad);
      expect(loadSeen('/one'), bad).toBeNull();
    }
  });
});

describe('changed pages on the graph', () => {
  const model = webModel({
    pages: [webPage('entities/a'), webPage('entities/b'), webPage('entities/c')],
    links: [link('entities/a', 'entities/b', null), link('entities/b', 'entities/c', null)],
  });
  const derived = derive(model);
  const graph = buildGraph(derived);
  const palette = PALETTES.light;

  function looks(highlight: LitPages) {
    const visible = computeVisible(graph, derived, DEFAULT_GRAPH, null, null);
    const ctx = withHover(graph, { derived, settings: DEFAULT_GRAPH, selected: null, highlight, palette, time: null, visible }, null);
    const page = (id: string) => nodeLook(derived.pageById.get(`entities/${id}`) as Page, ctx);
    const edge = (a: string, b: string) =>
      edgeColor(graph.getEdgeAttributes(`entities/${a}`, `entities/${b}`), false, `entities/${a}`, `entities/${b}`, ctx).dimmed;
    return { page, edge };
  }

  it('lights them up like recall hits, without a rank before the name', () => {
    const ranks = { 'entities/a': 1, 'entities/b': 1 };
    const changed = looks({ since: '2026-03-01T10:00:00Z', ranks, named: true });
    expect(changed.page('a')).toMatchObject({ color: palette.kind.entity, dimmed: false, labelPrefix: '' });
    expect(changed.page('c')).toMatchObject({ color: palette.dim, dimmed: true });
    expect([changed.edge('a', 'b'), changed.edge('b', 'c')]).toEqual([false, true]);
    expect(looks({ query: 'q', ranks }).page('a').labelPrefix).toBe('1. ');
  });

  it('writes their names only while there are few enough to read', () => {
    const ids = Array.from({ length: 26 }, (_, i) => `entities/p${i}`);
    const many = derive(webModel({ pages: [...ids.map((id) => webPage(id)), webPage('meta/aside', { kind: 'meta' })] }));
    const settings: GraphSettings = { ...DEFAULT_GRAPH, hiddenKinds: ['meta'] };
    const visible = computeVisible(buildGraph(many), many, settings, null, null);
    const named = (highlight: LitPages | null) => {
      const ctx = {
        derived: many,
        settings,
        selected: null,
        highlight,
        palette,
        time: null,
        visible,
        hovered: null,
        near: new Set<string>(),
      };
      return nodeLook(many.pageById.get('entities/p0') as Page, ctx).forceLabel;
    };
    const changed = (list: string[]) => {
      const changes = list.map((id): CommitChange => ({ status: 'M', id }));
      const now = { ...many, model: { ...many.model, commits: [commit(1), commit(2, changes)] } };
      return litPages({ since: { hash: 'c1', date: '2026-03-01T10:00:00+01:00' } }, now, visible);
    };
    expect([named(changed(ids.slice(0, 25))), named(changed(ids))]).toEqual([true, false]);
    expect(named({ query: 'q', ranks: Object.fromEntries(ids.map((id) => [id, 1])) })).toBe(true);
    // A page that is not drawn has no name to write.
    expect(named(changed([...ids.slice(0, 25), 'meta/aside']))).toBe(true);
  });

  it('follows the commits that land while the graph is open', () => {
    const since = { hash: 'c1', date: '2026-03-01T10:00:00+01:00' };
    const commits = [commit(1, [{ status: 'M', id: 'entities/a' }]), commit(2, [{ status: 'M', id: 'entities/b' }])];
    const lit = (list: Commit[]) => litPages({ since }, derive({ ...model, commits: list }), new Set())?.ranks;
    expect(lit(commits)).toEqual({ 'entities/b': 1 });
    expect(lit([...commits, commit(3, [{ status: 'M', id: 'entities/c' }])])).toEqual({ 'entities/b': 1, 'entities/c': 1 });
  });
});

describe('the button that shows them', () => {
  const derived = derive(webModel({ pages: [webPage('entities/a'), webPage('hot', { type: 'meta', kind: 'nav' })], commits: history }));

  /** The "Show on graph" button when one commit after the mark changed these pages. */
  function button(...ids: string[]): string {
    const fresh = [
      commit(
        2,
        ids.map((id) => ({ status: 'M', id })),
      ),
    ];
    const seen = { hash: 'c1', date: '2026-03-01T10:00:00+01:00' };
    const html = renderToStaticMarkup(createElement(SinceVisit, { derived, seen, fresh, only: false, onOnly: () => {}, onMark: () => {} }));
    return html.match(/<button[^>]*>Show on graph/)?.[0] ?? '';
  }

  it('counts only the pages the graph draws: navigation pages start hidden there', () => {
    expect(button('entities/a', 'hot')).toContain('the 1 page created or changed');
    expect(button('entities/a', 'hot')).not.toContain('disabled');
  });

  it('is off when none of them would light up', () => {
    expect(button('hot')).toContain('disabled=""');
    expect(button('hot')).toContain('No page changed since');
  });

  it('leaves out archived pages too, while the graph hides them', () => {
    const archived = webPage('entities/old', { indexed: false });
    expect(hiddenOnGraph(archived, DEFAULT_GRAPH)).toBe(false);
    expect(hiddenOnGraph(archived, { ...DEFAULT_GRAPH, showArchived: false })).toBe(true);
  });
});
