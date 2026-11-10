import type { Link, Page, Relation, VaultModel } from '../../src/shared/model.ts';

// Synthetic models for the SPA's pure logic. Kept apart from test/helpers, which
// imports src/core (Node-only): test/web is type-checked with the web project.

export function webPage(id: string, overrides: Partial<Page> = {}): Page {
  const stem = id.slice(id.lastIndexOf('/') + 1);
  return {
    id,
    path: `wiki/${id}.md`,
    stem,
    folder: id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '',
    title: stem,
    description: null,
    type: 'entity',
    kind: 'entity',
    status: null,
    domain: null,
    tags: [],
    created: null,
    updated: null,
    address: null,
    indexed: true,
    bytes: 100,
    words: 10,
    frontmatter: {},
    frontmatterError: null,
    frontmatterCuts: [],
    git: { first: null, last: null, commits: [] },
    ...overrides,
  };
}

export function link(source: string, target: string, since: string | null, overrides: Partial<Link> = {}): Link {
  return { source, target, body: 1, related: false, since, ...overrides };
}

export function relation(from: string, predicate: string, to: string, since: string | null, overrides: Partial<Relation> = {}): Relation {
  return {
    from,
    predicate,
    to,
    declaredOnFrom: true,
    declaredOnTo: false,
    hasInverse: false,
    known: true,
    expectedOnFrom: false,
    expectedOnTo: false,
    since,
    ...overrides,
  };
}

export function webModel(overrides: Partial<VaultModel> = {}): VaultModel {
  return {
    schema: 1,
    version: 1,
    generatedAt: '2026-06-01T00:00:00Z',
    buildMs: 1,
    vault: { root: '/vault', name: 'vault', remote: null, branch: null, head: null, capabilities: { git: true, recall: false } },
    pages: [],
    links: [],
    relations: [],
    unresolved: [],
    commits: [],
    ghosts: [],
    hot: null,
    health: [],
    ...overrides,
  };
}
