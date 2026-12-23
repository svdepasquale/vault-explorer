import type { Page, RecallCandidate } from '../../../shared/model.ts';

/**
 * How to read `RecallCandidate.score` for one response:
 * - fused: several embedding models, each cosine z-scored within the BM25
 *   candidates of the query, then averaged;
 * - cosine: a single model, raw cosine similarity (retrieve.py's default since 2026-10-22);
 * - none: the rerank did not run, so the score is a placeholder.
 */
export type ScoreMode = 'fused' | 'cosine' | 'none';

export interface StrategyInfo {
  /** hybrid = BM25 + embedding rerank; degraded = the rerank failed, BM25 order. */
  kind: 'hybrid' | 'degraded' | 'bm25' | 'unknown';
  label: string;
  /** Embedding models that reranked, display names. */
  models: string[];
  /** A cross-encoder rescored the shortlist on top of the models (rerank.py's WIKI_CE). */
  crossEncoder: boolean;
  /** Why the rerank did not run (degraded / bm25). */
  reason: string | null;
  scoreMode: ScoreMode;
  raw: string | null;
}

// rerank.py's rerank_source values for the no-op paths.
const NOOP_REASONS: Record<string, string> = {
  'noop-no-backend':
    'no embedding backend was available (the local llama-embedding binary or its model files are missing, or the configured HTTP backend is down)',
  'noop-no-model': 'the embedding models are not available on the backend',
  'noop-embed-error': 'embedding failed while answering this query',
};

/** `llamacpp2/text-embedding-nomic-embed-text-v1.5@f16` → `nomic-embed-text-v1.5`. */
function modelName(id: string): string {
  return id
    .replace(/^[^/]*\//, '')
    .replace(/^text-embedding-/, '')
    .replace(/@[^@]*$/, '');
}

export function readStrategy(raw: string | null, candidates: readonly RecallCandidate[]): StrategyInfo {
  const scores = candidates.flatMap((c) => (c.score === null ? [] : [c.score]));
  const outsideUnit = scores.some((s) => s < 0 || s > 1);
  if (raw?.includes('noop')) {
    const code = /noop[-a-z]*/.exec(raw)?.[0] ?? 'noop';
    return {
      kind: 'degraded',
      label: 'BM25 only',
      models: [],
      crossEncoder: false,
      reason: NOOP_REASONS[code] ?? 'the rerank stage did not run',
      scoreMode: 'none',
      raw,
    };
  }
  // rerank.py marks a cross-encoded run by appending +ce to the model list; the scores stay
  // cosine slots, so +ce is a flag, not a second embedding model.
  const cosine = raw ? /rerank:cosine:(.+?)(\+ce)?$/.exec(raw) : null;
  if (cosine?.[1]) {
    const models = cosine[1].split('+').map(modelName).filter(Boolean);
    const crossEncoder = Boolean(cosine[2]);
    return {
      kind: 'hybrid',
      label: 'Hybrid',
      models,
      crossEncoder,
      reason: null,
      scoreMode: models.length > 1 || outsideUnit ? 'fused' : 'cosine',
      raw,
    };
  }
  if (raw === 'bm25-only') {
    return {
      kind: 'bm25',
      label: 'BM25 only',
      models: [],
      crossEncoder: false,
      reason: 'the rerank was switched off',
      scoreMode: 'none',
      raw,
    };
  }
  return {
    kind: 'unknown',
    label: 'Unknown strategy',
    models: [],
    crossEncoder: false,
    reason: null,
    scoreMode: scores.length === 0 ? 'none' : outsideUnit ? 'fused' : 'cosine',
    raw,
  };
}

const MINUS = '−';

export function formatScore(value: number, mode: ScoreMode): string {
  if (mode !== 'fused') return value.toFixed(3);
  const rounded = Math.round(value * 100) / 100;
  const sign = rounded > 0 ? '+' : rounded < 0 ? MINUS : '';
  return `${sign}${Math.abs(rounded).toFixed(2)}`;
}

export function formatBm25(value: number): string {
  return value.toFixed(2);
}

const HEADING = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;
const DELIMITER = /^\s*\|?[\s:|-]*-[\s:|-]*$/;

/** Table rows that lost their header would render as a run of pipes: one list line each instead. */
function looseRows(lines: string[]): string[] {
  let end = 0;
  while (lines[end]?.trimEnd().endsWith('|')) end++;
  if (end === 0 || DELIMITER.test(lines[1] ?? '')) return lines;
  const rows = lines.slice(0, end).flatMap((line) => {
    if (DELIMITER.test(line)) return [];
    // A pipe escaped for the table is part of its cell.
    const cells = line.split(/(?<!\\)\|/).map((cell) => cell.trim());
    return [`- ${cells.filter(Boolean).join(' · ')}`];
  });
  const rest = lines.slice(end);
  // Without a blank line the text after would run on as part of the last item.
  return rest[0]?.trim() ? [...rows, '', ...rest] : [...rows, ...rest];
}

/** A chunk can start inside a code block: without its opening fence, all that follows the closing one would read as code. */
function openFence(lines: string[]): string[] {
  const fences = lines.flatMap((line, i) => (/^ {0,3}```/.test(line) ? [i] : []));
  const first = fences[0];
  if (first === undefined || fences.length % 2 === 0) return lines;
  // A closing fence is bare and follows the code directly; an opening one usually follows a blank line.
  const closes = lines[first]?.trim() === '```' && Boolean(lines[first - 1]?.trim());
  return closes ? ['```', ...lines] : lines;
}

/**
 * The Markdown to show for a chunk. A chunk opens with the end of the one before it, so it starts
 * under the heading of its section when it holds that heading; headings left at the top repeat
 * what the result already says.
 */
export function excerptOf(chunk: string, section: string | null): string {
  let lines = chunk.replace(/…\[truncated\]$/, '…').split('\n');
  const at = section === null ? -1 : lines.findLastIndex((line) => HEADING.exec(line)?.[1] === section);
  const cut = at >= 0 && lines.slice(at + 1).some((line) => line.trim() && !HEADING.test(line));
  if (cut) lines = lines.slice(at + 1);
  const start = lines.findIndex((line) => line.trim() && !HEADING.test(line));
  if (start < 0) return lines.join('\n').trim();
  const body = openFence(looseRows(lines.slice(start)))
    .join('\n')
    .trim();
  // A small letter at the very start: the chunk begins in the middle of a sentence.
  return !cut && /^[a-z,;:)\]]/.test(body) ? `… ${body}` : body;
}

/** Page id → chunk ranks (1-based) in the list. */
function ranksByPage(candidates: readonly RecallCandidate[]): Map<string, number[]> {
  const map = new Map<string, number[]>();
  candidates.forEach((c, i) => {
    if (!c.pageId) return;
    const list = map.get(c.pageId);
    if (list) list.push(i + 1);
    else map.set(c.pageId, [i + 1]);
  });
  return map;
}

/** What the graph is handed: the ranks as listed, a page with two passages keeping both; pages the vault does not have are left out. */
export function graphRanks(candidates: readonly RecallCandidate[], pageById: ReadonlyMap<string, Page>): Record<string, number[]> {
  return Object.fromEntries([...ranksByPage(candidates)].filter(([id]) => pageById.has(id)));
}

export interface ErrorCopy {
  title: string;
  hint: string;
  /** A command that fixes it, when there is an obvious one. */
  command?: string;
}

const ENGINE_NOTE =
  'The command finds the scripts the way the explorer finds retrieve.py: VAULT_ENGINE, else the vault-engine checkout next to the vault. A vault that still carries its own scripts/ runs them from the vault folder instead.';

/**
 * Run maintenance scripts from the engine checkout the server would use for retrieve.py.
 * Its scripts find the vault through WIKI_VAULT, not the working directory.
 */
function engineCommand(vault: string, ...scripts: string[]): string {
  const root = vault.replace(/\/+$/, '');
  const run = scripts.map((s) => `python3 scripts/${s}`).join(' && ');
  // The engine default is built from $WIKI_VAULT at run time: a raw path inside ${…:-…} would stop at its first '}'.
  return `export WIKI_VAULT=${shellQuote(root)} && cd "\${VAULT_ENGINE:-$WIKI_VAULT/../vault-engine}" && ${run}`;
}

function shellQuote(text: string): string {
  return /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`;
}

export function errorCopy(code: string, vault: string): ErrorCopy {
  switch (code) {
    case 'not-provisioned':
      return {
        title: 'The retrieval index is not built',
        hint: `retrieve.py found no BM25 index or no chunks in this vault. Build them with the index refresh, then run the query again. ${ENGINE_NOTE}`,
        command: engineCommand(vault, 'contextual-prefix.py --all', 'bm25-index.py build'),
      };
    case 'unsupported':
      return {
        title: 'This vault has no retrieval script',
        hint: 'Recall runs scripts/retrieve.py from a vault-engine checkout next to the vault (or VAULT_ENGINE, or the vault’s own scripts/), and none was found. The other views work as usual.',
      };
    case 'timeout':
      return {
        title: 'Retrieval took too long',
        hint: `retrieve.py did not answer in time. Usually many new chunks were waiting to be embedded; pre-embed them once, then retry. ${ENGINE_NOTE}`,
        command: engineCommand(vault, 'rerank.py --embed-all'),
      };
    case 'failed':
      return {
        title: 'retrieve.py failed',
        hint: 'The script exited with an error. Its last lines are below; running the same query in a terminal shows the full trace.',
      };
    case 'spawn':
      return {
        title: 'python3 could not be started',
        hint: 'The explorer server could not run python3. Check that python3 is on the PATH of the process that started the explorer.',
      };
    case 'bad-request':
      return {
        title: 'The query was rejected',
        hint: 'A query must be non-empty and at most 500 characters long.',
      };
    case 'bad-output':
      return {
        title: 'retrieve.py answered with something unexpected',
        hint: 'Its output was not JSON: the script may print extra text, or a newer version changed its format.',
      };
    case 'no-vault':
      return { title: 'No vault is open', hint: 'Choose a vault first, then run the query again.' };
    case 'network':
      return {
        title: 'The explorer server did not answer',
        hint: 'It may have stopped. Start it again, reload this page and retry.',
      };
    default:
      return { title: 'Recall failed', hint: 'The server reported an error running the query.' };
  }
}
