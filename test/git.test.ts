import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { diffPath, isFrontmatterLinkLine, parseLog, readRepoInfo, sanitizeRemote } from '../src/core/git.ts';
import { makeTempDir, removeTempDir } from './helpers/fixture.ts';
import { commitAll, initRepo } from './helpers/git.ts';

// `git log --name-status --format=%x1e%H%x1f%aI%x1f%s` framing.
const RECORD = '\x1e';
const FIELD = '\x1f';
const record = (hash: string, date: string, subject: string, ...lines: string[]): string =>
  `${RECORD}${hash}${FIELD}${date}${FIELD}${subject}\n\n${lines.join('\n')}\n`;

describe('parseLog', () => {
  it('reads A, M and D changes, newest first as git prints them', () => {
    const out =
      record('c2', '2026-02-01T10:00:00+00:00', 'alpha: edit, legacy: drop', 'M\tentities/alpha.md', 'D\tentities/legacy.md') +
      record('c1', '2026-01-01T09:30:00+01:00', 'seed', 'A\tentities/alpha.md', 'A\tentities/legacy.md');
    expect(parseLog(out)).toEqual([
      {
        hash: 'c2',
        date: '2026-02-01T10:00:00+00:00',
        subject: 'alpha: edit, legacy: drop',
        changes: [
          { status: 'M', path: 'entities/alpha.md' },
          { status: 'D', path: 'entities/legacy.md' },
        ],
      },
      {
        hash: 'c1',
        date: '2026-01-01T09:30:00+01:00',
        subject: 'seed',
        changes: [
          { status: 'A', path: 'entities/alpha.md' },
          { status: 'A', path: 'entities/legacy.md' },
        ],
      },
    ]);
  });

  it('reads renames with any similarity score, keeping the old path', () => {
    const out = record('c3', '2026-03-01T00:00:00Z', 'renames', 'R100\tentities/draft.md\tentities/final.md', 'R087\ta.md\tb.md');
    expect(parseLog(out)[0]?.changes).toEqual([
      { status: 'R', from: 'entities/draft.md', path: 'entities/final.md' },
      { status: 'R', from: 'a.md', path: 'b.md' },
    ]);
  });

  it('reads a copy as an addition of the new path', () => {
    const out = record('c4', '2026-03-02T00:00:00Z', 'copy', 'C075\tsources/a.md\tsources/a-copy.md');
    expect(parseLog(out)[0]?.changes).toEqual([{ status: 'A', path: 'sources/a-copy.md' }]);
  });

  it('reads a type change (file ↔ symlink) as a modification', () => {
    const out = record('c5', '2026-03-03T00:00:00Z', 'type change', 'T\tmeta/linked.md');
    expect(parseLog(out)[0]?.changes).toEqual([{ status: 'M', path: 'meta/linked.md' }]);
  });

  it('keeps paths with spaces and non-ASCII characters (core.quotepath=off)', () => {
    const out = record('c6', '2026-03-04T00:00:00Z', 'names', 'A\tentities/my page.md', 'A\tentities/città.md');
    expect(parseLog(out)[0]?.changes).toEqual([
      { status: 'A', path: 'entities/my page.md' },
      { status: 'A', path: 'entities/città.md' },
    ]);
  });

  it('unquotes the paths git C-quotes, on both sides of a rename', () => {
    // Copied from `git -c core.quotepath=off log --name-status` on names holding a backslash and a ".
    const out = record(
      'c6b',
      '2026-03-05T00:00:00Z',
      'odd names',
      `A\t${String.raw`"b/a\\tb.md"`}`,
      `R100\t${String.raw`"b/x \"q\".md"`}\t${String.raw`"b/y \"r\".md"`}`,
    );
    expect(parseLog(out)[0]?.changes).toEqual([
      { status: 'A', path: String.raw`b/a\tb.md` },
      { status: 'R', from: 'b/x "q".md', path: 'b/y "r".md' },
    ]);
  });

  it('ignores unknown status letters and incomplete lines', () => {
    const out = record('c7', '2026-03-05T00:00:00Z', 'noise', 'X\tweird.md', 'U\tunmerged.md', 'R100\tonly-one-path.md', 'M', 'M\tkept.md');
    expect(parseLog(out)[0]?.changes).toEqual([{ status: 'M', path: 'kept.md' }]);
  });

  it('keeps a commit without changes and an empty subject', () => {
    expect(parseLog(record('c8', '2026-03-06T00:00:00Z', ''))).toEqual([
      { hash: 'c8', date: '2026-03-06T00:00:00Z', subject: '', changes: [] },
    ]);
  });

  it('skips records without a date and returns nothing for empty output', () => {
    expect(parseLog(`${RECORD}c9\n\nM\ta.md\n`)).toEqual([]);
    expect(parseLog('')).toEqual([]);
    expect(parseLog('\n')).toEqual([]);
  });
});

describe('diffPath', () => {
  it('unquotes a C-quoted path, keeping an escaped backslash a backslash', () => {
    expect(diffPath(String.raw`"b/a\\tb.md"`)).toBe(String.raw`b/a\tb.md`);
  });

  it('unquotes a C-quoted name with a space and quotes, dropping the trailing tab', () => {
    expect(diffPath(`${String.raw`"b/x \"q\".md"`}\t`)).toBe('b/x "q".md');
  });

  it('leaves an unquoted path alone', () => {
    expect(diffPath('entities/my page.md\t')).toBe('entities/my page.md');
  });
});

describe('sanitizeRemote', () => {
  it('strips user info from URL remotes', () => {
    expect(sanitizeRemote('https://someone:not-a-real-credential@example.invalid/owner/repo.git')).toBe(
      'https://example.invalid/owner/repo.git',
    );
    expect(sanitizeRemote('ssh://git@example.invalid:22/owner/repo.git')).toBe('ssh://example.invalid:22/owner/repo.git');
  });

  it('leaves scp-style and credential-free remotes alone', () => {
    expect(sanitizeRemote('git@example.invalid:owner/repo.git')).toBe('git@example.invalid:owner/repo.git');
    expect(sanitizeRemote('https://example.invalid/owner/repo.git')).toBe('https://example.invalid/owner/repo.git');
  });
});

describe('readRepoInfo', () => {
  let root: string;
  let plainWiki: string;
  let otherRepo: string;

  beforeAll(async () => {
    root = await makeTempDir('nogit-env');
    plainWiki = join(root, 'wiki');
    await mkdir(plainWiki, { recursive: true });
    await writeFile(join(plainWiki, 'page.md'), '---\ntype: meta\n---\n\nAbout the page.\n');
    otherRepo = await makeTempDir('other-repo');
    await initRepo(otherRepo);
    await writeFile(join(otherRepo, 'a.md'), 'a\n');
    await commitAll(otherRepo, 'seed', '2026-01-01T00:00:00Z');
  });

  afterAll(async () => {
    await removeTempDir(root);
    await removeTempDir(otherRepo);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('reports no repository for a directory outside one', async () => {
    expect(await readRepoInfo(plainWiki)).toBeNull();
  });

  it('ignores the environment variables that point git at another repository', async () => {
    vi.stubEnv('GIT_DIR', join(otherRepo, '.git'));
    // Reloaded after the stub so the module sees it however it builds its environment.
    vi.resetModules();
    const { readRepoInfo: readFromFreshModule } = await import('../src/core/git.ts');
    expect(await readFromFreshModule(plainWiki)).toBeNull();
  });
});

describe('isFrontmatterLinkLine', () => {
  it('accepts quoted wikilink values of YAML keys and list items', () => {
    for (const line of [
      '  depends_on: ["[[gamma]]"]',
      'related: ["[[alpha]]", "[[gamma|Gamma, the source]]"]',
      '  hosted_on: "[[beta]]"',
      "    - '[[gamma]]'",
      '  - "[[entities/beta]]"  # moved\r',
    ]) {
      expect(isFrontmatterLinkLine(line), line).toBe(true);
    }
  });

  it('rejects body lines, prose after a key and unquoted links', () => {
    for (const line of [
      'See [[beta]].',
      '- [[alpha]]',
      '- Restart with the [[rotate]] runbook.',
      'Note: see "[[beta]]" first',
      '| beta | [[entities/beta\\|beta]] |',
    ]) {
      expect(isFrontmatterLinkLine(line), line).toBe(false);
    }
  });
});
