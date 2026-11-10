import { describe, expect, it } from 'vitest';
import { errorCopy } from '../../src/web/views/recall/reading.ts';

describe('recall error commands', () => {
  it('runs the index refresh from the engine checkout, on this vault', () => {
    expect(errorCopy('not-provisioned', '/work/notes').command).toBe(
      `cd "\${VAULT_ENGINE:-/work/vault-engine}" && export WIKI_VAULT=/work/notes && python3 scripts/contextual-prefix.py --all && python3 scripts/bm25-index.py build`,
    );
    expect(errorCopy('timeout', '/work/notes/').command).toBe(
      `cd "\${VAULT_ENGINE:-/work/vault-engine}" && export WIKI_VAULT=/work/notes && python3 scripts/rerank.py --embed-all`,
    );
  });

  it('quotes paths for the shell', () => {
    expect(errorCopy('timeout', `/my "dir"/it's $x`).command).toBe(
      `cd "\${VAULT_ENGINE:-/my \\"dir\\"/vault-engine}" && export WIKI_VAULT='/my "dir"/it'\\''s $x' && python3 scripts/rerank.py --embed-all`,
    );
  });
});
