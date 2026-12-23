import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readRecallUsage } from '../src/server/usage.ts';
import { makeTempDir, removeTempDir } from './helpers/fixture.ts';

const NOW = Date.parse('2026-06-30T12:00:00');
const entry = (ts: string, ...pages: string[]): string => JSON.stringify({ ts, action: pages.length ? 'inject' : 'none', pages });

describe('readRecallUsage', () => {
  let root: string;
  beforeAll(async () => {
    root = await makeTempDir('usage');
    await mkdir(join(root, 'vault/.git'), { recursive: true });
    await mkdir(join(root, 'quiet/.git'), { recursive: true });
    await writeFile(join(root, 'quiet/.git/wiki-recall.log'), '');
  });
  afterAll(() => removeTempDir(root));

  it('counts the prompts that pointed to each page in the last 30 days', async () => {
    const lines = [
      entry('2026-05-01T09:00:00', 'wiki/entities/alpha.md'),
      entry('2026-06-20T09:00:00'),
      entry('2026-06-21T09:00:00', 'wiki/entities/alpha.md', 'wiki/entities/alpha.md', 'wiki/sources/gamma.md'),
      'not json',
      'null',
      entry('2026-06-22T09:00:00', 'wiki/entities/alpha.md', 'elsewhere/beta.md'),
      '{"ts":"2026-06-23T0',
    ];
    await writeFile(join(root, 'vault/.git/wiki-recall.log'), lines.join('\n'));
    expect(await readRecallUsage(join(root, 'vault'), NOW)).toEqual({
      since: '2026-06-20T09:00:00',
      days: 30,
      prompts: 2,
      pages: { 'entities/alpha': 2, 'sources/gamma': 1 },
    });
  });

  it('is null without a log, or with an empty one', async () => {
    expect(await readRecallUsage(join(root, 'nowhere'), NOW)).toBeNull();
    expect(await readRecallUsage(join(root, 'quiet'), NOW)).toBeNull();
  });
});
