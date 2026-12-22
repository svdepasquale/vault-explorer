import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readHistory } from '../src/core/git.ts';
import { buildVaultModel } from '../src/core/model.ts';
import type { VaultModel } from '../src/shared/model.ts';
import { makeTempDir, removeTempDir } from './helpers/fixture.ts';
import { commitAll, git, initRepo } from './helpers/git.ts';

// buildVaultModel keeps the git history it last read. Every case here moves something
// and compares the model with the one a process that never built this vault makes.

const NOW = new Date('2026-06-01T00:00:00Z');
const day = (n: number): string => `2026-05-${String(n).padStart(2, '0')}T09:00:00Z`;
const page = (body: string): string => `---\nname: Page\ntype: entity\n---\n${body}\n`;

let root: string;
let vault: string;

async function write(relative: string, text: string): Promise<void> {
  await mkdir(dirname(join(vault, relative)), { recursive: true });
  await writeFile(join(vault, relative), text);
}

/** The model without what differs between any two builds. */
async function build(dir = vault, buildModel = buildVaultModel): Promise<VaultModel> {
  return { ...(await buildModel(dir, { now: NOW })), buildMs: 0 };
}

async function buildFromScratch(dir = vault): Promise<VaultModel> {
  vi.resetModules();
  const { buildVaultModel: fresh } = await import('../src/core/model.ts');
  return build(dir, fresh);
}

/** How many `git log` processes `run` starts. */
async function countLogs(run: () => Promise<unknown>): Promise<number> {
  const trace = join(root, 'trace.txt');
  await rm(trace, { force: true });
  vi.stubEnv('GIT_TRACE', trace);
  try {
    await run();
  } finally {
    vi.unstubAllEnvs();
  }
  return (await readFile(trace, 'utf8')).split('\n').filter((line) => /built-in: git log\b/.test(line)).length;
}

beforeEach(async () => {
  root = await makeTempDir('history-cache');
  vault = join(root, 'vault');
  await write('wiki/entities/alpha.md', page('About alpha.'));
  await write('wiki/entities/beta.md', page('About beta.'));
  await initRepo(vault);
  await commitAll(vault, 'seed', day(1));
  await write('wiki/entities/alpha.md', page('About alpha, next to [[beta]].'));
  await commitAll(vault, 'alpha: link beta', day(2));
});

afterEach(() => removeTempDir(root));

describe('buildVaultModel — history kept between builds', () => {
  it('reads the log once while HEAD stays put, whatever is saved without a commit', async () => {
    expect(await countLogs(() => build())).toBe(2);
    await write('wiki/entities/beta.md', page('About beta, next to [[alpha]].'));
    await write('wiki/entities/new.md', page('Not committed.'));
    await rename(join(vault, 'wiki/entities/alpha.md'), join(vault, 'wiki/entities/renamed.md'));

    let model: VaultModel | undefined;
    expect(await countLogs(async () => (model = await build()))).toBe(0);
    expect(model?.pages.map((p) => p.id)).toEqual(['entities/beta', 'entities/new', 'entities/renamed']);
    expect(model).toEqual(await buildFromScratch());
  });

  const moves: [string, () => Promise<unknown>][] = [
    ['a new commit', () => commitBeta('beta: edit', 3)],
    ['an amended commit', () => git(vault, ['commit', '--quiet', '--amend', '-m', 'alpha: another subject'], day(2))],
    ['a reset to an earlier commit', () => git(vault, ['reset', '--quiet', '--hard', 'HEAD~1'])],
    ['a switch to another branch', () => git(vault, ['switch', '--quiet', 'other'])],
    ['a rebase onto another branch', () => git(vault, ['rebase', '--quiet', 'other'], day(5))],
    ['a replaced commit', () => git(vault, ['replace', '--graft', 'HEAD'])],
    [
      'a diff setting in the git config',
      async () => {
        await writeFile(join(root, 'order'), 'wiki/entities/beta.md\n');
        await git(vault, ['config', 'diff.orderFile', join(root, 'order')]);
      },
    ],
    ['an uncommitted .gitattributes', () => write('.gitattributes', '*.md -diff\n')],
  ];

  async function commitBeta(subject: string, n: number): Promise<void> {
    await write('wiki/entities/beta.md', page(`About beta (${subject}).`));
    await commitAll(vault, subject, day(n));
  }

  it.each(moves)('follows %s', async (_label, move) => {
    await git(vault, ['switch', '--quiet', '-c', 'other', 'HEAD~1']);
    await commitBeta('beta: on the other branch', 4);
    await git(vault, ['switch', '--quiet', 'main']);
    const before = await build();

    await move();

    const after = await build();
    expect(after).toEqual(await buildFromScratch());
    const history = ({ commits, links }: VaultModel): unknown => ({ commits, links });
    expect(history(after), 'the move must change the history').not.toEqual(history(before));
  });

  it('comes back to the history of a commit it has left', async () => {
    const before = await build();
    await git(vault, ['switch', '--quiet', '--detach', 'HEAD~1']);
    expect((await build()).commits).toHaveLength(1);
    await git(vault, ['switch', '--quiet', 'main']);
    expect(await build()).toEqual(before);
  });

  it('follows a shallow clone that is deepened under the same HEAD', async () => {
    const clone = join(root, 'clone');
    await git(root, ['clone', '--quiet', '--depth', '1', pathToFileURL(vault).href, clone]);
    expect((await build(clone)).commits).toHaveLength(1);
    await git(clone, ['fetch', '--quiet', '--unshallow']);
    expect((await build(clone)).commits).toHaveLength(2);
  });

  it('tells two vaults of one repository apart', async () => {
    await write('second/wiki/entities/gamma.md', page('About gamma.'));
    await commitAll(vault, 'gamma: in a second vault', day(3));
    expect((await build()).commits.map((c) => c.subject)).toEqual(['seed', 'alpha: link beta']);
    expect((await build(join(vault, 'second'))).commits.map((c) => c.subject)).toEqual(['gamma: in a second vault']);
  });

  it('starts reading once a repository gets its first commit', async () => {
    await rm(join(vault, '.git'), { recursive: true });
    await initRepo(vault);
    expect((await build()).vault.capabilities.git).toBe(false);
    await commitAll(vault, 'first', day(6));
    expect((await build()).commits.map((c) => c.subject)).toEqual(['first']);
  });
});

describe('readHistory', () => {
  it('stops at the commit asked for, so a commit landing meanwhile is not filed under the old HEAD', async () => {
    const first = (await git(vault, ['rev-parse', 'HEAD~1'])).trim();
    expect((await readHistory(join(vault, 'wiki'), first))?.map((c) => c.subject)).toEqual(['seed']);
  });
});
