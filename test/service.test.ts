import { describe, expect, it } from 'vitest';
import { VaultService } from '../src/server/service.ts';

describe('VaultService.version', () => {
  it('starts above any version an earlier process could have served', () => {
    // An open tab compares model versions and keys cached page bodies by them,
    // so a restarted server must not hand out version 1 again.
    const before = Date.now();
    const service = new VaultService({ lastVault: null, recent: [] });
    expect(service.version).toBeGreaterThanOrEqual(before);
  });
});
