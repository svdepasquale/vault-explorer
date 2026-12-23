import { PAGE_KINDS, type Page, type PageKind } from '../../../shared/model.ts';
import { calendarDaysSince } from '../../app/dates.ts';
import type { Derived } from '../../app/derived.ts';
import { relationFrom } from '../../app/relation-rows.ts';

export interface KindCount {
  kind: PageKind;
  count: number;
}

export interface VaultTotals {
  pages: number;
  indexed: number;
  links: number;
  relations: number;
  bytes: number;
  commits: number;
  /** Most numerous first. */
  kinds: KindCount[];
}

export interface PageCount {
  page: Page;
  value: number;
}

export interface NewPair {
  /** The two page ids, in order: a pair has no direction. */
  a: string;
  b: string;
  /** ISO date-time of the first link or relation between the two. */
  since: string;
  /** The typed relations between them, read from `a`; empty for a plain link. */
  relations: string[];
}

export const TOP = 5;
export const ACTIVE_DAYS = 30;
export const NEW_DAYS = 7;

export function vaultTotals({ model }: Derived): VaultTotals {
  const kinds = PAGE_KINDS.map((kind) => ({ kind, count: model.pages.filter((p) => p.kind === kind).length }))
    .filter((k) => k.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    pages: model.pages.length,
    indexed: model.pages.filter((p) => p.indexed).length,
    links: model.links.length,
    relations: model.relations.length,
    bytes: model.pages.reduce((sum, p) => sum + p.bytes, 0),
    commits: model.commits.length,
    kinds,
  };
}

/** Pages by distinct pages linking in; links from navigation pages do not count. */
export function mostLinked({ model, inbound }: Derived): PageCount[] {
  return model.pages
    .map((page) => ({ page, value: inbound.get(page.id) ?? 0 }))
    .filter((m) => m.value > 0)
    .sort((a, b) => b.value - a.value || a.page.id.localeCompare(b.page.id))
    .slice(0, TOP);
}

/** Pages by commits in the last 30 calendar days. Navigation pages change with every write, so they are left out. */
export function mostActive({ model }: Derived, now = Date.now()): PageCount[] {
  const recent = model.commits.map((c) => (calendarDaysSince(c.date, now) ?? ACTIVE_DAYS) < ACTIVE_DAYS);
  return model.pages
    .filter((page) => page.kind !== 'nav')
    .map((page) => ({ page, value: page.git.commits.filter((i) => recent[i]).length, last: Date.parse(page.git.last ?? '') || 0 }))
    .filter((m) => m.value > 0)
    .sort((a, b) => b.value - a.value || b.last - a.last || a.page.id.localeCompare(b.page.id))
    .slice(0, TOP)
    .map(({ page, value }) => ({ page, value }));
}

/**
 * Pairs of pages first connected in the last 7 calendar days, newest first. However many links and
 * relations join two pages, they are one pair, as old as the oldest of them. Navigation pages
 * link to everything, so their pairs say nothing.
 */
export function newPairs({ model, pageById }: Derived, now = Date.now()): NewPair[] {
  interface Found {
    a: string;
    b: string;
    since: string | null;
    relations: Set<string>;
  }
  const pairs = new Map<string, Found>();
  const see = (source: string, target: string, since: string | null): Found | null => {
    if (source === target || pageById.get(source)?.kind === 'nav' || pageById.get(target)?.kind === 'nav') return null;
    const [a, b] = source < target ? [source, target] : [target, source];
    const key = `${a}\n${b}`;
    let pair = pairs.get(key);
    if (!pair) {
      pair = { a, b, since: null, relations: new Set() };
      pairs.set(key, pair);
    }
    if (since && (!pair.since || Date.parse(since) < Date.parse(pair.since))) pair.since = since;
    return pair;
  };
  for (const l of model.links) see(l.source, l.target, l.since);
  for (const r of model.relations) {
    const pair = see(r.from, r.to, r.since);
    pair?.relations.add(relationFrom(pair.a, r));
  }

  return [...pairs.values()]
    .flatMap(({ a, b, since, relations }) =>
      since && (calendarDaysSince(since, now) ?? NEW_DAYS) < NEW_DAYS ? [{ a, b, since, relations: [...relations] }] : [],
    )
    .sort((x, y) => Date.parse(y.since) - Date.parse(x.since) || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
}
