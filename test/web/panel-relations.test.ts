import { describe, expect, it } from 'vitest';
import { relationRows } from '../../src/web/app/relation-rows.ts';
import { relation, webPage } from './model.ts';

describe('relationRows', () => {
  it('names a related_to partner once when both pages declare it', () => {
    const relations = [relation('entities/a', 'related_to', 'entities/b', null), relation('entities/b', 'related_to', 'entities/a', null)];
    expect(relationRows(webPage('entities/a'), relations)).toEqual([
      ['related to', [{ label: 'related to', other: 'entities/b', oneSided: null }]],
    ]);
  });

  it('reads a hosted_on/hosts pair from each side', () => {
    const pair = relation('entities/a', 'hosted_on', 'entities/b', null, {
      declaredOnTo: true,
      hasInverse: true,
      expectedOnFrom: true,
      expectedOnTo: true,
    });
    expect(relationRows(webPage('entities/a'), [pair])).toEqual([
      ['hosted on', [{ label: 'hosted on', other: 'entities/b', oneSided: null }]],
    ]);
    expect(relationRows(webPage('entities/b'), [pair])).toEqual([['hosts', [{ label: 'hosts', other: 'entities/a', oneSided: null }]]]);
  });

  it('keeps one row per distinct partner under a label', () => {
    const relations = [relation('entities/a', 'related_to', 'entities/b', null), relation('entities/a', 'related_to', 'entities/c', null)];
    const rows = relationRows(webPage('entities/a'), relations);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.[1].map((r) => r.other)).toEqual(['entities/b', 'entities/c']);
  });
});
