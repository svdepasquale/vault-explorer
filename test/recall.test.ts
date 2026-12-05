import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RecallError, runRecall } from '../src/server/recall.ts';
import { makeTempDir, removeTempDir } from './helpers/fixture.ts';

// A retrieve.py that reports what it was handed: its own argv, the query it read
// on stdin and WIKI_VAULT. Every branch drains stdin first, so the parent can
// always close the pipe without racing an EPIPE.
const STUB = `import json, os, sys

query = sys.stdin.read()

if query == "sentinel:not-provisioned":
    sys.exit(10)
if query == "sentinel:garbage":
    print("not json at all")
elif query == "sentinel:failed":
    sys.stderr.write("boom\\n")
    sys.exit(3)
else:
    print(json.dumps({"strategy": "hybrid", "candidates": [{
        "page_path": "wiki/entities/alpha.md",
        "chunk_id": "alpha#1",
        "rerank_score": "0.5",
        "bm25_score": 3,
        "text": json.dumps([sys.argv[1:], query, os.environ["WIKI_VAULT"]]),
    }]}))
`;

// VAULT_ENGINE is a documented knob the user may export; an empty one keeps this
// test on the stub below instead of whatever engine happens to be on the machine.
beforeAll(() => {
  vi.stubEnv('VAULT_ENGINE', '');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('runRecall — the retrieve.py bridge', () => {
  let root: string;
  let vault: string;

  beforeAll(async () => {
    root = await makeTempDir('recall');
    vault = join(root, 'vault');
    await mkdir(join(vault, 'wiki'), { recursive: true });
    await mkdir(join(vault, 'scripts'));
    await writeFile(join(vault, 'scripts', 'retrieve.py'), STUB);
  });

  afterAll(() => removeTempDir(root));

  // TIMEOUT_MS is a fixed constant the caller cannot shorten, so the timeout path
  // stays untested here; what is tested is argv, the exit codes and the output mapping.
  async function failure(query: string): Promise<RecallError> {
    const err = await runRecall(vault, query, 3).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(RecallError);
    return err as RecallError;
  }

  it('hands the query on stdin only, never as an argument', async () => {
    const query = '--top 999 alpha';
    const res = await runRecall(vault, query, 3);
    const candidate = res.candidates[0];
    const [argv, stubQuery, wikiVault] = JSON.parse(candidate?.snippet ?? '') as [string[], string, string];

    expect(argv).toEqual(['-', '--top', '3', '--chunks']);
    expect(stubQuery).toBe(query);
    expect(wikiVault).toBe(vault);
    expect(res.query).toBe(query);
    expect(res.strategy).toBe('hybrid');
    expect(res.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('maps the candidate fields onto a RecallCandidate', async () => {
    const res = await runRecall(vault, 'alpha', 3);
    const candidate = res.candidates[0];

    expect(res.candidates).toHaveLength(1);
    expect(candidate?.pageId).toBe('entities/alpha');
    expect(candidate?.path).toBe('wiki/entities/alpha.md');
    expect(candidate?.chunkId).toBe('alpha#1');
    expect(candidate?.score).toBe(0.5);
    expect(candidate?.bm25).toBe(3);
  });

  it('reports an unbuilt index as not-provisioned', async () => {
    expect(await failure('sentinel:not-provisioned').then((e) => e.code)).toBe('not-provisioned');
  });

  it('reports output that is not JSON as bad-output', async () => {
    expect(await failure('sentinel:garbage').then((e) => e.code)).toBe('bad-output');
  });

  it('reports any other non-zero exit as failed, with the stderr tail', async () => {
    const err = await failure('sentinel:failed');
    expect(err.code).toBe('failed');
    expect(err.message).toBe('retrieve.py exited with 3: boom');
  });

  it('reports a vault with no retrieve.py as unsupported', async () => {
    const err = await runRecall(join(root, 'bare'), 'alpha', 3).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(RecallError);
    expect((err as RecallError).code).toBe('unsupported');
  });
});
