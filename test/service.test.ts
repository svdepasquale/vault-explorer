import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { VaultService } from '../src/server/service.ts';
import { makeTempDir, removeTempDir } from './helpers/fixture.ts';
import { commitAll, initRepo } from './helpers/git.ts';

// Two vaults small enough to build in a few milliseconds, each holding page ids
// the other does not, so a model can always be traced back to its vault.
const PAGES_OF = new Map<string, string[]>();

let configHome: string;
let root: string;
let vaultA: string;
let vaultB: string;
/** The one vault here that is a git repository, with one commit. */
let vaultGit: string;
let service: VaultService | undefined;

async function writeVault(dir: string, ids: string[]): Promise<void> {
  await Promise.all(
    ids.map(async (id) => {
      const file = join(dir, 'wiki', `${id}.md`);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, `---\nname: ${id}\ntype: entity\n---\n# ${id}\n`);
    }),
  );
}

/** Collects every emit, and reports the ones that announce a foreign model. */
function recordEmits(svc: VaultService): { versions: number[]; mismatches: string[] } {
  const versions: number[] = [];
  const mismatches: string[] = [];
  svc.subscribe((version) => {
    versions.push(version);
    const model = svc.model;
    if (model && model.vault.root !== svc.vault) {
      mismatches.push(`model of ${model.vault.root} announced while ${svc.vault} is selected`);
    }
  });
  return { versions, mismatches };
}

beforeAll(async () => {
  // select() remembers the vault with saveConfig, which writes
  // $XDG_CONFIG_HOME/vault-explorer/config.json: without the stub a test run
  // replaces the developer's own config with fixture paths.
  configHome = await makeTempDir('service-config');
  vi.stubEnv('XDG_CONFIG_HOME', configHome);
  vi.stubEnv('VAULT_ENGINE', '');

  root = await makeTempDir('service');
  vaultA = join(root, 'vault-a');
  vaultB = join(root, 'vault-b');
  const pagesA = ['entities/alpha', 'index'];
  const pagesB = ['entities/beta', 'index'];
  await writeVault(vaultA, pagesA);
  await writeVault(vaultB, pagesB);
  vaultGit = join(root, 'vault-git');
  await writeVault(vaultGit, ['entities/alpha', 'index']);
  await initRepo(vaultGit);
  await commitAll(vaultGit, 'seed', '2026-01-05T09:00:00Z');
  PAGES_OF.set(vaultA, pagesA);
  PAGES_OF.set(vaultB, pagesB);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await removeTempDir(configHome);
  await removeTempDir(root);
});

afterEach(() => {
  service?.close();
  service = undefined;
});

describe('VaultService.version', () => {
  it('starts above any version an earlier process could have served', () => {
    // An open tab compares model versions and keys cached page bodies by them,
    // so a restarted server must not hand out version 1 again.
    const before = Date.now();
    const svc = new VaultService({ lastVault: null, recent: [] });
    expect(svc.version).toBeGreaterThanOrEqual(before);
  });
});

describe('VaultService.select — overlapping vault switches', () => {
  it('never announces a model that belongs to another vault', async () => {
    const svc = new VaultService({ lastVault: null, recent: [] });
    service = svc;
    const { mismatches } = recordEmits(svc);
    const selected: (string | null)[] = [];
    svc.subscribe(() => selected.push(svc.vault));

    // The second select starts once the first vault is being built, and moves the
    // selection on before that build ends: its model is discarded, and the build
    // the second select asked for meanwhile runs after it.
    const rebuild = svc.rebuild.bind(svc);
    let second: Promise<void> | undefined;
    vi.spyOn(svc, 'rebuild').mockImplementationOnce(() => {
      const first = rebuild();
      second = svc.select(vaultB);
      return first;
    });
    await svc.select(vaultA);
    await second;

    expect(selected[0], 'the selection must move on before the first build ends').toBe(vaultB);
    expect(mismatches).toEqual([]);
    expect(svc.model?.vault.root).toBe(vaultB);
  });

  it('ends on a model of the vault it stayed on', async () => {
    service = new VaultService({ lastVault: null, recent: [] });
    await Promise.all([service.select(vaultA), service.select(vaultB)]);

    // Which vault wins is timing; only the pairing is fixed.
    const vault = service.vault;
    const expected = vault ? PAGES_OF.get(vault) : undefined;
    if (!expected) throw new Error(`${vault ?? 'nothing'} selected, expected one of ${[...PAGES_OF.keys()].join(', ')}`);
    expect(service.model?.vault.root).toBe(vault);
    expect(service.model?.pages.map((p) => p.id).sort()).toEqual([...expected].sort());
    expect(service.error).toBeNull();
  });
});

describe('VaultService.rebuild', () => {
  it('builds once and re-runs once for the calls that arrived during the build', async () => {
    service = new VaultService({ lastVault: null, recent: [] });
    await service.select(vaultA);
    const { versions } = recordEmits(service);

    // The calls that find a build already running only mark the model dirty; the
    // single re-run after it covers all of them.
    await Promise.all([service.rebuild(), service.rebuild(), service.rebuild()]);

    expect(versions).toHaveLength(2);
  });
});

describe('VaultService — a vault that changes on disk', () => {
  const pageIds = (): string[] | undefined => service?.model?.pages.map((p) => p.id);

  it('picks up a page saved while the first build was running', async () => {
    // The first `git log` comes after the build has read the pages: a page that
    // appears at that moment is missing from the model being built.
    const { stdout } = await promisify(execFile)('sh', ['-c', 'command -v git']);
    const bin = join(root, 'bin');
    const late = join(vaultGit, 'wiki/entities/late.md');
    await mkdir(bin);
    await writeFile(
      join(bin, 'git'),
      `#!/bin/sh\ncase " $* " in *" log "*) [ -e '${late}' ] || echo '# Late' > '${late}' ;; esac\nexec '${stdout.trim()}' "$@"\n`,
      { mode: 0o755 },
    );
    const path = process.env['PATH'] ?? '';
    vi.stubEnv('PATH', `${bin}${delimiter}${path}`);
    service = new VaultService({ lastVault: null, recent: [] });
    try {
      await service.select(vaultGit);
    } finally {
      vi.stubEnv('PATH', path);
    }
    await vi.waitFor(() => expect(pageIds()).toContain('entities/late'), { timeout: 4000, interval: 50 });
  });

  it('is already watching when the first build starts', async () => {
    // The test above can pass without it: macOS may report changes made just before the watch began.
    service = new VaultService({ lastVault: null, recent: [] });
    const watching: number[] = [];
    const rebuild = service.rebuild.bind(service);
    vi.spyOn(service, 'rebuild').mockImplementation(async () => {
      watching.push(service?.['watchers'].length ?? 0);
      await rebuild();
    });
    await service.select(vaultGit);
    expect(watching[0]).toBeGreaterThan(0);
  });

  it('rebuilds after a save, and after a commit that leaves the pages as they are', async () => {
    service = new VaultService({ lastVault: null, recent: [] });
    await service.select(vaultGit);
    const { versions } = recordEmits(service);
    const commits = service.model?.commits.length ?? 0;
    expect(commits).toBeGreaterThan(0);

    // Polled on the model rather than on the next emit: one change can cause more than one rebuild.
    await writeVault(vaultGit, ['entities/saved']);
    await vi.waitFor(() => expect(pageIds()).toContain('entities/saved'), { timeout: 4000, interval: 50 });
    expect(service.model?.commits).toHaveLength(commits);

    await commitAll(vaultGit, 'entities/saved: first version', '2026-01-06T09:00:00Z');
    await vi.waitFor(() => expect(service?.model?.commits).toHaveLength(commits + 1), { timeout: 4000, interval: 50 });
    // The version announced is the one a client will find.
    expect(versions.at(-1)).toBe(service.version);
    expect(service.model?.version).toBe(service.version);
  }, 10_000);
});
