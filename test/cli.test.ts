import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const MAIN = fileURLToPath(new URL('../src/server/main.ts', import.meta.url));

/** Run the CLI and collect its exit code and stderr. Only cases that exit before binding a port. */
function run(args: string[], env: Record<string, string>): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [MAIN, ...args], { env: { ...process.env, ...env }, timeout: 10_000 }, (err, _stdout, stderr) => {
      resolve({ code: err ? ((err as { code?: number }).code ?? null) : 0, stderr });
    });
  });
}

describe('port validation', () => {
  it('names the bad value and its source when it comes from the environment', async () => {
    const { code, stderr } = await run(['--no-open'], { VAULT_EXPLORER_PORT: '7418x' });
    expect(code).toBe(1);
    expect(stderr).toContain('"7418x"');
    expect(stderr).toContain('$VAULT_EXPLORER_PORT');
  });

  it('names the bad value and its source when it comes from --port', async () => {
    const { code, stderr } = await run(['--no-open', '--port', '70000'], { VAULT_EXPLORER_PORT: '' });
    expect(code).toBe(1);
    expect(stderr).toContain('"70000"');
    expect(stderr).toContain('--port');
  });
});
