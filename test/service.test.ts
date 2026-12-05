import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { VaultService } from '../src/server/service.ts';
import { makeTempDir, removeTempDir } from './helpers/fixture.ts';

// Two vaults small enough to build in a few milliseconds, each holding page ids
// the other does not, so a model can always be traced back to its vault.
const PAGES_OF = new Map<string, string[]>();

let configHome: string;
let root: string;
let vaultA: string;
let vaultB: string;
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
    service = new VaultService({ lastVault: null, recent: [] });
    const { versions, mismatches } = recordEmits(service);

    // Neither select is awaited before the other starts, so the two vault checks
    // finish in no fixed order and the build of the vault that loses the race may
    // still be running when the selection moves on: that model is discarded.
    await Promise.all([service.select(vaultA), service.select(vaultB)]);

    expect(versions.length).toBeGreaterThan(0);
    expect(mismatches).toEqual([]);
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
