import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RecallUsage } from '../shared/model.ts';
import { pageIdOf } from './recall.ts';

const DAYS = 30;

/**
 * Which pages the vault's automatic recall hook pointed Claude to in the last 30 days, from its log
 * (`.git/wiki-recall.log` in the vault: one JSON object a line, no prompt text). The log is untracked,
 * so it only knows the sessions of this machine. Null when the vault has none.
 */
export async function readRecallUsage(vault: string, now = Date.now()): Promise<RecallUsage | null> {
  let text: string;
  try {
    text = await readFile(join(vault, '.git', 'wiki-recall.log'), 'utf8');
  } catch {
    return null;
  }
  const usage: RecallUsage = { since: null, days: DAYS, prompts: 0, pages: {} };
  for (const line of text.split('\n')) {
    let entry: { ts?: unknown; pages?: unknown } | null;
    try {
      entry = JSON.parse(line) as typeof entry;
    } catch {
      continue; // the last line may be half written
    }
    if (typeof entry?.ts !== 'string') continue;
    const at = Date.parse(entry.ts);
    if (Number.isNaN(at) || at < now - DAYS * 86_400_000) continue;
    usage.since ??= entry.ts;
    if (!Array.isArray(entry.pages) || entry.pages.length === 0) continue;
    usage.prompts++;
    for (const id of new Set(entry.pages.flatMap((path) => (typeof path === 'string' ? (pageIdOf(path) ?? []) : []))))
      usage.pages[id] = (usage.pages[id] ?? 0) + 1;
  }
  return usage.since === null ? null : usage;
}
