import { describe, expect, it } from 'vitest';
import type { RecallCandidate } from '../../src/shared/model.ts';
import { readStrategy } from '../../src/web/views/recall/reading.ts';

// Strategy strings as retrieve.py reports them, with the synthetic fixture's scores.
function candidate(score: number, bm25: number): RecallCandidate {
  return { pageId: 'entities/alpha', path: 'wiki/entities/alpha.md', chunkId: 'alpha#1', score, bm25, line: 1, snippet: 'alpha' };
}

describe('recall strategy reading', () => {
  it('reads a single embedding model as raw cosine', () => {
    const strategy = readStrategy('bm25+rerank:cosine:llamacpp2/text-embedding-qwen3-embedding-0.6b', [candidate(0.61, 4.2)]);
    expect(strategy.kind).toBe('hybrid');
    expect(strategy.scoreMode).toBe('cosine');
    expect(strategy.models).toEqual(['qwen3-embedding-0.6b']);
    expect(strategy.crossEncoder).toBe(false);
  });

  it('reads the cross-encoder marker as a flag, not as a second model', () => {
    const strategy = readStrategy('bm25+rerank:cosine:llamacpp2/text-embedding-qwen3-embedding-0.6b+ce', [candidate(0.61, 4.2)]);
    expect(strategy.kind).toBe('hybrid');
    expect(strategy.scoreMode).toBe('cosine');
    expect(strategy.models).toEqual(['qwen3-embedding-0.6b']);
    expect(strategy.crossEncoder).toBe(true);
  });

  it('reads several embedding models as fused z-scores', () => {
    const strategy = readStrategy(
      'bm25+rerank:cosine:llamacpp2/text-embedding-qwen3-embedding-0.6b+llamacpp2/text-embedding-nomic-embed-text-v1.5',
      [candidate(0.9, 4.2), candidate(0.4, 3.1)],
    );
    expect(strategy.scoreMode).toBe('fused');
    expect(strategy.models).toEqual(['qwen3-embedding-0.6b', 'nomic-embed-text-v1.5']);
    expect(strategy.crossEncoder).toBe(false);
  });

  it('reads a rerank that did not run as degraded', () => {
    const strategy = readStrategy('bm25+rerank:noop-no-backend', [candidate(0, 4.2)]);
    expect(strategy.kind).toBe('degraded');
    expect(strategy.scoreMode).toBe('none');
    expect(strategy.crossEncoder).toBe(false);
  });

  it('reads a switched-off rerank as BM25 only', () => {
    const strategy = readStrategy('bm25-only', [candidate(0, 4.2)]);
    expect(strategy.kind).toBe('bm25');
    expect(strategy.scoreMode).toBe('none');
    expect(strategy.crossEncoder).toBe(false);
  });
});
