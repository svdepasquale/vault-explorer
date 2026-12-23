import { describe, expect, it } from 'vitest';
import type { Commit } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import { mostActive, mostLinked, newPairs, vaultTotals } from '../../src/web/views/overview/stats.ts';
import { link, relation, webModel, webPage } from './model.ts';

// Noon, so a few hours either side stay on the same calendar day in every zone the tests run in.
const NOW = Date.parse('2026-06-30T12:00:00Z');
const commit = (date: string): Commit => ({ hash: date, date, subject: date, changes: [] });
const history = (...commits: number[]) => ({ first: null, last: null, commits });

describe('most active pages', () => {
  it('counts the commits of the last 30 calendar days and leaves navigation pages out', () => {
    const model = webModel({
      commits: [commit('2026-05-31T12:00:00Z'), commit('2026-06-01T12:00:00Z'), commit('2026-06-30T10:00:00Z')],
      pages: [
        webPage('entities/old', { git: history(0) }),
        webPage('entities/once', { git: history(0, 1) }),
        webPage('entities/twice', { git: history(1, 2) }),
        webPage('hot', { kind: 'nav', git: history(0, 1, 2) }),
      ],
    });
    expect(mostActive(derive(model), NOW).map((m) => [m.page.id, m.value])).toEqual([
      ['entities/twice', 2],
      ['entities/once', 1],
    ]);
  });
});

describe('new connections', () => {
  const pages = ['a', 'b', 'c', 'd'].map((n) => webPage(`entities/${n}`));

  it('counts one pair once, however many links and relations join it', () => {
    const model = webModel({
      pages,
      links: [link('entities/b', 'entities/a', '2026-06-29T12:00:00Z'), link('entities/a', 'entities/b', '2026-06-28T12:00:00Z')],
      relations: [relation('entities/a', 'depends_on', 'entities/b', '2026-06-30T10:00:00Z')],
    });
    expect(newPairs(derive(model), NOW)).toEqual([
      { a: 'entities/a', b: 'entities/b', since: '2026-06-28T12:00:00Z', relations: ['→ depends on'] },
    ]);
  });

  it('reads the relations from the first page, whichever of the two declares them', () => {
    const on = '2026-06-30T10:00:00Z';
    const how = (...relations: ReturnType<typeof relation>[]) => newPairs(derive(webModel({ pages, relations })), NOW)[0]?.relations;
    expect(how(relation('entities/b', 'depends_on', 'entities/a', on))).toEqual(['← dependency of']);
    expect(how(relation('entities/b', 'hosted_on', 'entities/a', on))).toEqual(['← hosts']);
    const both = [relation('entities/a', 'depends_on', 'entities/b', on), relation('entities/b', 'depends_on', 'entities/a', on)];
    expect(how(...both)).toEqual(['→ depends on', '← dependency of']);
  });

  it('keeps the pairs first connected in the last 7 calendar days, newest first', () => {
    const model = webModel({
      pages: [...pages, webPage('index', { kind: 'nav' })],
      links: [
        link('entities/a', 'entities/b', '2026-06-24T12:00:00Z'),
        link('entities/a', 'entities/c', '2026-06-23T12:00:00Z'),
        // An older link between the two makes the pair old.
        link('entities/b', 'entities/c', '2026-06-29T12:00:00Z'),
        link('entities/c', 'entities/b', '2026-01-01T12:00:00Z'),
        link('entities/c', 'entities/d', '2026-06-30T10:00:00Z'),
        link('entities/b', 'entities/d', null),
        link('index', 'entities/d', '2026-06-30T10:00:00Z'),
      ],
    });
    expect(newPairs(derive(model), NOW).map((p) => `${p.a} ${p.b}`)).toEqual(['entities/c entities/d', 'entities/a entities/b']);
  });
});

describe('vault statistics', () => {
  it('totals the model and ranks pages by who links in', () => {
    const model = webModel({
      pages: [webPage('entities/a', { bytes: 10 }), webPage('entities/b', { bytes: 20, indexed: false })],
      links: [link('entities/a', 'entities/b', null)],
    });
    const derived = derive(model);
    expect(vaultTotals(derived)).toEqual({
      pages: 2,
      indexed: 1,
      links: 1,
      relations: 0,
      bytes: 30,
      commits: 0,
      kinds: [{ kind: 'entity', count: 2 }],
    });
    expect(mostLinked(derived).map((m) => [m.page.id, m.value])).toEqual([['entities/b', 1]]);
  });
});
