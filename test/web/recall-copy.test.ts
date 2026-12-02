import { describe, expect, it } from 'vitest';
import { errorCopy } from '../../src/web/views/recall/reading.ts';

describe('recall error commands', () => {
  it('runs the index refresh from the engine checkout, on this vault', () => {
    expect(errorCopy('not-provisioned', '/work/notes').command).toBe(
      `export WIKI_VAULT=/work/notes && cd "\${VAULT_ENGINE:-$WIKI_VAULT/../vault-engine}" && python3 scripts/contextual-prefix.py --all && python3 scripts/bm25-index.py build`,
    );
    expect(errorCopy('timeout', '/work/notes/').command).toBe(
      `export WIKI_VAULT=/work/notes && cd "\${VAULT_ENGINE:-$WIKI_VAULT/../vault-engine}" && python3 scripts/rerank.py --embed-all`,
    );
  });

  it('quotes paths for the shell', () => {
    expect(errorCopy('timeout', `/my "dir"/it's $x`).command).toBe(
      `export WIKI_VAULT='/my "dir"/it'\\''s $x' && cd "\${VAULT_ENGINE:-$WIKI_VAULT/../vault-engine}" && python3 scripts/rerank.py --embed-all`,
    );
  });

  it('keeps a brace or a backtick in the parent path out of the parameter expansion', () => {
    expect(errorCopy('timeout', '/p/notes}x/vault').command).toBe(
      `export WIKI_VAULT='/p/notes}x/vault' && cd "\${VAULT_ENGINE:-$WIKI_VAULT/../vault-engine}" && python3 scripts/rerank.py --embed-all`,
    );
    expect(errorCopy('timeout', '/p/tick`x/vault').command).toBe(
      `export WIKI_VAULT='/p/tick\`x/vault' && cd "\${VAULT_ENGINE:-$WIKI_VAULT/../vault-engine}" && python3 scripts/rerank.py --embed-all`,
    );
  });
});
