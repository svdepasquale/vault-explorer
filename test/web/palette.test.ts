import { describe, expect, it } from 'vitest';
import { FRESHNESS_BUCKETS, freshnessBucket } from '../../src/web/app/palette.ts';

describe('freshnessBucket', () => {
  it('puts each age in the bucket its legend label names', () => {
    expect([0, 7, 8, 30, 31, 90, 91, 10_000].map(freshnessBucket)).toEqual([3, 3, 2, 2, 1, 1, 0, 0]);
    expect(FRESHNESS_BUCKETS.map((b) => b.label)).toEqual(['older than 90 days', '31–90 days', '8–30 days', 'last 7 days']);
  });
});
