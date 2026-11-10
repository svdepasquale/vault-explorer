import { describe, expect, it } from 'vitest';
import { hashUpdate, parseHash, toHash } from '../../src/web/app/route.ts';

describe('hash route', () => {
  it('round-trips a view and page', () => {
    expect(parseHash(toHash('health', 'entities/a b'))).toEqual({ view: 'health', page: 'entities/a b' });
    expect(parseHash('#decisions')).toEqual({ view: 'graph', page: null });
  });

  it('leaves a deep link alone once the state matches it', () => {
    expect(hashUpdate('#/health?page=entities%2Fx', 'health', 'entities/x')).toBeNull();
  });

  it('normalises a URL that already reads as the state without a history entry', () => {
    expect(hashUpdate('', 'graph', null)).toEqual({ mode: 'replace', hash: '#/graph' });
    expect(hashUpdate('#decisions', 'graph', null)).toEqual({ mode: 'replace', hash: '#/graph' });
  });

  it('pushes a real navigation', () => {
    expect(hashUpdate('#/graph', 'health', 'entities/x')).toEqual({ mode: 'push', hash: '#/health?page=entities%2Fx' });
  });
});
