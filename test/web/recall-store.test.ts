import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecallCandidate, RecallResponse } from '../../src/shared/model.ts';
import { CLAUDE_TOP, useRecall } from '../../src/web/views/recall/recallStore.ts';

const candidate = (n: number): RecallCandidate => ({
  pageId: `entities/p${n}`,
  path: `wiki/entities/p${n}.md`,
  chunkId: `c-${n}`,
  score: 1 / n,
  bm25: n,
  line: n,
  snippet: `Chunk ${n}.`,
});

/** Answers like the server: the first `top` of one fixed ranking of 12 chunks. */
const recall = vi.fn(async (_path: string, init: RequestInit): Promise<Response> => {
  const { query, top } = JSON.parse(String(init.body)) as { query: string; top: number };
  const candidates = Array.from({ length: 12 }, (_, i) => candidate(i + 1)).slice(0, top);
  return Response.json({ query, strategy: 'bm25', elapsedMs: 5, candidates } satisfies RecallResponse);
});

const state = (): ReturnType<typeof useRecall.getState> => useRecall.getState();
const shownIds = (): (string | null)[] | undefined => state().current?.response?.candidates.map((c) => c.pageId);

beforeEach(() => {
  vi.stubGlobal('fetch', recall);
  recall.mockClear();
  useRecall.setState({ current: null, lastDone: null, history: [] });
});
afterEach(() => vi.unstubAllGlobals());

describe('top', () => {
  const freshTop = async (saved: string | null): Promise<number> => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'vault-explorer.recall.top' ? saved : null) });
    vi.resetModules();
    const { useRecall: fresh } = await import('../../src/web/views/recall/recallStore.ts');
    return fresh.getState().top;
  };

  it('starts at the depth Claude reads, until another choice is saved', async () => {
    expect(await freshTop(null)).toBe(CLAUDE_TOP);
    expect(await freshTop('7')).toBe(CLAUDE_TOP);
    expect(await freshTop('8')).toBe(8);
  });
});

describe('narrow', () => {
  it('cuts the run on screen without another query, and the state around it follows', async () => {
    await state().run('/vault', 'how is it deployed?', 12);
    const full = state().current;
    state().narrow(5);
    state().narrow(3);

    expect(recall).toHaveBeenCalledTimes(1);
    expect(shownIds()).toEqual(['entities/p1', 'entities/p2', 'entities/p3']);
    expect(state().current).toMatchObject({ id: full?.id, top: 3, status: 'done', query: 'how is it deployed?' });
    // The view shows `lastDone` dimmed during the next run: it must be the cut list too.
    expect(state().lastDone).toBe(state().current);
    expect(state().history.map((h) => [h.query, h.top])).toEqual([['how is it deployed?', 3]]);
    // The run it was cut from is left whole.
    expect(full?.response?.candidates).toHaveLength(12);
  });

  it('leaves a list alone that is not longer than asked', async () => {
    await state().run('/vault', 'q', 5);
    const before = state().current;
    state().narrow(5);
    state().narrow(12);
    expect(state().current).toBe(before);
  });

  it('does nothing while a run is on its way or after one failed', async () => {
    const pending = state().run('/vault', 'q', 12);
    state().narrow(3);
    expect(state().current).toMatchObject({ status: 'running', top: 12 });
    await pending;
    expect(shownIds()).toHaveLength(12);

    recall.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await state().run('/vault', 'q', 12);
    state().narrow(3);
    expect(state().current).toMatchObject({ status: 'error', top: 12 });
  });
});
