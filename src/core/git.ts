import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const REDIRECTS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX'];

/**
 * Environment for every git call, built per call so a later change is seen.
 * Stripped of the variables that point git at another repository (a git hook
 * exports GIT_DIR/GIT_WORK_TREE to its children): the vault repository is
 * always the one found from the working directory.
 *
 * Read-only: `--no-optional-locks` + GIT_OPTIONAL_LOCKS=0 keep git from
 * refreshing the index of a repo another process (the vault's auto-commit
 * hook) may be writing to at the same time.
 */
function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !REDIRECTS.includes(key))),
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  };
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['--no-optional-locks', '-c', 'core.quotepath=off', ...args], {
    cwd,
    env: gitEnv(),
    maxBuffer: 128 * 1024 * 1024,
    encoding: 'utf8',
  });
  return stdout;
}

async function gitOrNull(cwd: string, args: string[]): Promise<string | null> {
  try {
    const out = (await git(cwd, args)).trim();
    return out || null;
  } catch {
    return null;
  }
}

export interface GitRepoInfo {
  toplevel: string;
  gitDir: string;
  branch: string | null;
  /** Abbreviated HEAD, for display. */
  head: string | null;
  /** Full hash of HEAD, null before the first commit. */
  commit: string | null;
  remote: string | null;
}

/** Strip `user:token@` from an HTTPS remote so it never reaches the UI. */
export function sanitizeRemote(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, '$1');
}

export async function readRepoInfo(dir: string): Promise<GitRepoInfo | null> {
  const paths = await gitOrNull(dir, ['rev-parse', '--show-toplevel', '--absolute-git-dir']);
  if (!paths) return null;
  const [toplevel, gitDir] = paths.split('\n');
  if (!toplevel || !gitDir) return null;
  const [branch, head, commit, remote] = await Promise.all([
    gitOrNull(dir, ['symbolic-ref', '--short', '-q', 'HEAD']),
    gitOrNull(dir, ['rev-parse', '--short', 'HEAD']),
    gitOrNull(dir, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']),
    gitOrNull(dir, ['remote', 'get-url', 'origin']),
  ]);
  return { toplevel, gitDir, branch, head, commit, remote: remote ? sanitizeRemote(remote) : null };
}

/**
 * What the output of `readHistory` and `readLinkHistory` depends on, as one
 * comparable string: the directory and the commit they start from, the replace refs
 * that can rewrite its ancestry, and the settings that shape a diff (config, and the
 * `diff` attribute of `files`, which git reads from the working tree). Uncommitted
 * changes to the pages are not in it: the log never shows them.
 * Not covered until the next commit: a grafts file, the content of a file the config
 * only names (`diff.orderFile`), and an uncommitted attribute rule for a page name that
 * no longer exists.
 * Null in a shallow clone, whose log grows under the same commit when it is deepened.
 */
export async function readHistoryKey(dir: string, commit: string, files: string[]): Promise<string | null> {
  const [shallow, replaced, config, attributes] = await Promise.all([
    gitOrNull(dir, ['rev-parse', '--is-shallow-repository']),
    gitOrNull(dir, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/replace/']),
    gitOrNull(dir, ['config', '--get-regexp', '^(core|diff|i18n|log)\\.']),
    gitOrNull(dir, ['check-attr', 'diff', '--', ...files]),
  ]);
  if (shallow !== 'false') return null;
  const special = attributes?.split('\n').filter((line) => !line.endsWith(': unspecified'));
  return JSON.stringify([dir, commit, replaced, config, special]);
}

export interface RawChange {
  status: 'A' | 'M' | 'D' | 'R';
  /** Path relative to the directory the log was read from. */
  path: string;
  from?: string;
}

export interface RawCommit {
  hash: string;
  date: string;
  subject: string;
  changes: RawChange[];
}

const RECORD = '\x1e';
const FIELD = '\x1f';

/**
 * Undo git's C-quoting: a path wrapped in double quotes (the form git uses for
 * names containing `"` or `\`, even with core.quotepath=off) loses the quotes and
 * its `\"`, `\\`, `\t`, `\n` escapes are resolved in a single pass, so `\\t` stays
 * a backslash followed by a t rather than turning into a tab.
 */
function unquote(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"')) return path;
  return path.slice(1, -1).replace(/\\(["\\tn])/g, (_, c) => (c === 't' ? '\t' : c === 'n' ? '\n' : c));
}

/** Parse `git log --name-status --format=%x1e%H%x1f%aI%x1f%s` output, newest first as git prints it. */
export function parseLog(output: string): RawCommit[] {
  const commits: RawCommit[] = [];
  for (const record of output.split(RECORD)) {
    if (!record.trim()) continue;
    const [header = '', ...lines] = record.split('\n');
    const [hash, date, subject] = header.split(FIELD);
    if (!hash || !date) continue;
    const changes: RawChange[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      const code = parts[0]?.[0];
      if (code === 'R' && parts[1] && parts[2]) changes.push({ status: 'R', from: unquote(parts[1]), path: unquote(parts[2]) });
      else if (code === 'C' && parts[2]) changes.push({ status: 'A', path: unquote(parts[2]) });
      else if (code === 'A' && parts[1]) changes.push({ status: 'A', path: unquote(parts[1]) });
      else if (code === 'D' && parts[1]) changes.push({ status: 'D', path: unquote(parts[1]) });
      else if ((code === 'M' || code === 'T') && parts[1]) changes.push({ status: 'M', path: unquote(parts[1]) });
    }
    commits.push({ hash, date, subject: subject ?? '', changes });
  }
  return commits;
}

/**
 * History of everything under `dir` (the vault's wiki/) up to `commit`, paths
 * relative to it, oldest first. Returns null when git cannot read it.
 */
export async function readHistory(dir: string, commit: string): Promise<RawCommit[] | null> {
  try {
    const out = await git(dir, [
      'log',
      '--no-merges',
      '--relative',
      '--name-status',
      '-M',
      `--format=${RECORD}%H${FIELD}%aI${FIELD}%s`,
      commit,
      '--',
      '.',
    ]);
    return parseLog(out).reverse();
  } catch {
    return null;
  }
}

/** Path from a `+++ b/<path>` header: git appends a tab after names with spaces and C-quotes odd ones. */
export function diffPath(raw: string): string {
  return unquote(raw.replace(/\t.*$/, ''));
}

/** ISO dates of the first commits that wrote a wikilink target on a page, one per zone. */
export interface LinkDates {
  /** A frontmatter value line (`relations:` or `related:`). */
  frontmatter?: string;
  /** Any other line. */
  body?: string;
}

const QUOTED_LINK = String.raw`(?:"\[\[[^\]\n]*\]\]"|'\[\[[^\]\n]*\]\]')`;
const FRONTMATTER_LINK_LINE = new RegExp(
  String.raw`^[ \t]*(?:[A-Za-z_][\w-]*:[ \t]*|-[ \t]+)(?:${QUOTED_LINK}|\[[ \t]*${QUOTED_LINK}(?:[ \t]*,[ \t]*${QUOTED_LINK})*[ \t]*,?[ \t]*\])[ \t]*(?:#.*)?\r?$`,
);

/**
 * Whether a diff line has the shape of a frontmatter wikilink value: a YAML key or
 * list item whose value is a quoted `"[[...]]"` or an inline list of them
 * (`depends_on: ["[[a]]"]`, `- "[[a]]"`). `--unified=0` hunks carry no `---`
 * fences, so the line shape is all there is to go on; a body line written in
 * that shape counts as frontmatter, and an unquoted YAML value counts as body.
 */
export function isFrontmatterLinkLine(line: string): boolean {
  return FRONTMATTER_LINK_LINE.test(line);
}

/**
 * When each wikilink target was first written on each page, up to `commit`: one
 * `git log -p --unified=0` pass over wiki/, reading added lines only.
 * Returns pageId → (raw target → first dates in the frontmatter and in the body),
 * so typed edges and body links get dates of their own.
 * History follows each file through renames (a path freed by a rename starts a new
 * lineage), and a page deleted then re-created at the same path keeps its earlier dates.
 * Known limit: under `--unified=0` a line inside a fenced block cannot be told apart.
 */
export async function readLinkHistory(
  dir: string,
  commit: string,
  extract: (line: string) => string[],
): Promise<Map<string, Map<string, LinkDates>> | null> {
  let out: string;
  try {
    out = await git(dir, [
      'log',
      '--reverse',
      '--no-merges',
      '--relative',
      '-p',
      '-M',
      '--unified=0',
      '--no-color',
      '--no-ext-diff',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      `--format=${RECORD}%H${FIELD}%aI`,
      commit,
      '--',
      '.',
    ]);
  } catch {
    return null;
  }

  interface Lineage {
    path: string;
    seen: Map<string, LinkDates>;
  }
  const lineages: Lineage[] = [];
  const live = new Map<string, Lineage>();
  const lineageAt = (path: string): Lineage => {
    let lineage = live.get(path);
    if (!lineage) {
      lineage = { path, seen: new Map() };
      lineages.push(lineage);
      live.set(path, lineage);
    }
    return lineage;
  };

  for (const record of out.split(RECORD)) {
    if (!record) continue;
    const newline = record.indexOf('\n');
    const header = newline >= 0 ? record.slice(0, newline) : record;
    const date = header.split(FIELD)[1];
    if (!date) continue;
    let page: Lineage | null = null;
    let renameFrom: string | null = null;
    let deleting = false;
    for (const line of record.slice(newline + 1).split('\n')) {
      if (line.startsWith('diff --git ')) {
        page = null;
        renameFrom = null;
        deleting = false;
      } else if (line.startsWith('rename from ')) {
        renameFrom = diffPath(line.slice(12));
      } else if (line.startsWith('rename to ')) {
        const to = diffPath(line.slice(10));
        const lineage = renameFrom ? live.get(renameFrom) : undefined;
        if (renameFrom && lineage) {
          live.delete(renameFrom);
          lineage.path = to;
          live.set(to, lineage);
        }
      } else if (line.startsWith('deleted file mode')) {
        deleting = true;
      } else if (line.startsWith('--- ')) {
        if (deleting) live.delete(diffPath(line.slice(4)).replace(/^a\//, ''));
      } else if (line.startsWith('+++ ')) {
        const raw = diffPath(line.slice(4));
        const path = raw.replace(/^b\//, '');
        page = raw !== '/dev/null' && /\.md$/i.test(path) ? lineageAt(path) : null;
      } else if (page && line.startsWith('+') && line.includes('[[')) {
        const zone = isFrontmatterLinkLine(line.slice(1)) ? 'frontmatter' : 'body';
        for (const target of extract(line.slice(1))) {
          let dates = page.seen.get(target);
          if (!dates) {
            dates = {};
            page.seen.set(target, dates);
          }
          dates[zone] ??= date;
        }
      }
    }
  }

  const firstSeen = new Map<string, Map<string, LinkDates>>();
  for (const lineage of lineages) {
    if (!/\.md$/i.test(lineage.path)) continue;
    const id = lineage.path.replace(/\.md$/i, '');
    let merged = firstSeen.get(id);
    if (!merged) {
      merged = new Map();
      firstSeen.set(id, merged);
    }
    for (const [target, dates] of lineage.seen) mergeLinkDates(merged, target, dates);
  }
  return firstSeen;
}

/** Fold `dates` into `into[key]`, keeping the earlier date of each zone. */
export function mergeLinkDates(into: Map<string, LinkDates>, key: string, dates: LinkDates): void {
  let known = into.get(key);
  if (!known) {
    known = {};
    into.set(key, known);
  }
  for (const zone of ['frontmatter', 'body'] as const) {
    const date = dates[zone];
    const current = known[zone];
    if (date && (!current || Date.parse(date) < Date.parse(current))) known[zone] = date;
  }
}
