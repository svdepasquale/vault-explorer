// Pure helpers for the Health view: the state sentence, grouping, filtering, the checklist
// handed to Claude, the page lists and the per-predicate symmetry of typed relations.
import {
  isOneSided,
  HEALTH_CHECKS,
  HOT_WARNING_SHARE,
  PREDICATES,
  STALE_STATUSES,
  type HealthCheck,
  type HealthIssue,
  type Page,
  type RecallUsage,
  type Relation,
  type Severity,
} from '../../../shared/model.ts';
import { plural } from '../../app/format.ts';

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/** Every check the server runs, in schema order. */
export const ALL_CHECKS = Object.keys(HEALTH_CHECKS) as HealthCheck[];

const CHECK_INFO = HEALTH_CHECKS as Record<string, { label: string; description: string } | undefined>;

export function checkInfo(check: string): { label: string; description: string } {
  return CHECK_INFO[check] ?? { label: check, description: '' };
}

export interface Filters {
  check: HealthCheck | null;
  query: string;
}

export const NO_FILTERS: Filters = { check: null, query: '' };

export function hasFilters(f: Filters): boolean {
  return f.check !== null || f.query.trim() !== '';
}

/** Every whitespace-separated term must appear in the check, a page id or the message. */
export function matches(issue: HealthIssue, f: Filters): boolean {
  if (f.check && issue.check !== f.check) return false;
  const terms = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [issue.check, checkInfo(issue.check).label, issue.page ?? '', issue.other ?? '', issue.message].join('\n').toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

export interface CheckGroup {
  check: HealthCheck;
  /** Worst severity among the group's issues (hot-budget varies with the data). */
  severity: Severity;
  issues: HealthIssue[];
}

/** Issues grouped by check: worst severity first, then schema order. */
export function groupByCheck(issues: readonly HealthIssue[]): CheckGroup[] {
  const byCheck = new Map<HealthCheck, HealthIssue[]>();
  for (const issue of issues) {
    const list = byCheck.get(issue.check);
    if (list) list.push(issue);
    else byCheck.set(issue.check, [issue]);
  }
  const order = (check: HealthCheck): number => {
    const i = ALL_CHECKS.indexOf(check);
    return i < 0 ? ALL_CHECKS.length : i;
  };
  return [...byCheck]
    .map(([check, list]) => ({
      check,
      severity: list.reduce<Severity>((worst, i) => (SEVERITY_RANK[i.severity] < SEVERITY_RANK[worst] ? i.severity : worst), 'info'),
      issues: list,
    }))
    .sort(
      (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || order(a.check) - order(b.check) || a.check.localeCompare(b.check),
    );
}

/** `- [ ] <check> · [[page]] — message`; the other page is appended only when the message does not name it. */
export function checklistLine(issue: HealthIssue): string {
  const page = issue.page ? ` · [[${issue.page}]]` : '';
  const other = issue.other && !issue.message.includes(issue.other) ? ` (→ [[${issue.other}]])` : '';
  return `- [ ] ${issue.check}${page} — ${issue.message.replace(/\s+/g, ' ').trim()}${other}`;
}

export function describeFilters(f: Filters): string {
  const parts: string[] = [];
  if (f.check) parts.push(`check ${f.check}`);
  const query = f.query.trim();
  if (query) parts.push(`search "${query}"`);
  return parts.join(', ');
}

export function toChecklist(issues: readonly HealthIssue[], vault: string, f: Filters): string {
  const scope = describeFilters(f);
  const heading = `Vault health (${vault}): ${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}${scope ? ` — ${scope}` : ''}`;
  return `${heading}\n\n${issues.map(checklistLine).join('\n')}\n`;
}

export interface State {
  errors: number;
  warnings: number;
  title: string;
  /** What is there to review without being wrong. */
  detail: string;
}

/** The sentence the view opens with: errors and warnings in the title, information below it. */
export function healthState(issues: readonly HealthIssue[]): State {
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const wrong = [errors && plural(errors, 'error'), warnings && plural(warnings, 'warning')].filter(Boolean);
  const info = issues.filter((i) => i.severity === 'info');
  const stale = info.filter((i) => i.check === 'stale').length;
  const large = info.filter((i) => i.check === 'oversized').length;
  const other = info.length - stale - large;
  const review = [
    stale && plural(stale, 'stale page'),
    large && `${plural(large, 'large page')} for review`,
    other && plural(other, 'other note'),
  ].filter(Boolean);
  return {
    errors,
    warnings,
    title: wrong.length ? wrong.join(' and ') : 'No errors or warnings',
    detail: review.length ? review.join(' · ') : 'Nothing else to review',
  };
}

export type BudgetState = 'ok' | 'near' | 'over';

/** The thresholds of the server's `hot-budget` check. */
export function budgetState(bytes: number, budget: number): BudgetState {
  if (bytes > budget) return 'over';
  return bytes > budget * HOT_WARNING_SHARE ? 'near' : 'ok';
}

/**
 * Indexed pages the automatic recall did not point to in the window it counted, by id.
 * Navigation pages are left out: they are not what a search is meant to find.
 */
export function neverRecalled(pages: readonly Page[], usage: RecallUsage): Page[] {
  return pages.filter((p) => p.indexed && p.kind !== 'nav' && !usage.pages[p.id]).sort((a, b) => a.id.localeCompare(b.id));
}

/** Whole UTC days from the frontmatter `updated` to the model build, as the server's stale check counts them. */
export function daysSinceUpdated(page: Page, builtAt: string): number | null {
  const updated = page.updated ? Date.parse(`${page.updated}T00:00:00Z`) : Number.NaN;
  const days = Math.floor((Date.parse(builtAt) - updated) / 86_400_000);
  return Number.isNaN(days) ? null : Math.max(0, days);
}

export interface AgedPage {
  page: Page;
  days: number;
}

/**
 * Pages with an active-like status, longest without an update first. Same scope as the stale check:
 * archived pages are exempt, and only the frontmatter `updated` counts, with no git fallback.
 */
export function longestUntouched(pages: readonly Page[], builtAt: string, top = 10): AgedPage[] {
  return pages
    .filter((p) => p.indexed && p.status !== null && STALE_STATUSES.includes(p.status))
    .flatMap((page) => {
      const days = daysSinceUpdated(page, builtAt);
      return days === null ? [] : [{ page, days }];
    })
    .sort((a, b) => b.days - a.days || a.page.id.localeCompare(b.page.id))
    .slice(0, top);
}

export interface SymmetryRow {
  predicate: string;
  inverse: string;
  total: number;
  /** No declaration missing: on both pages, or on one where the schema asks no more. */
  both: number;
  /** Declared with the forward name only: the target page lacks `inverse:`. */
  forwardOnly: number;
  /** Declared with the inverse name only: the source page lacks `predicate:`. */
  inverseOnly: number;
}

export interface Symmetry {
  /** Predicates with an inverse, most one-sided relations first. */
  rows: SymmetryRow[];
  /** Predicates in use without an inverse: one side is enough, so they are not checked. */
  oneWay: { predicate: string; count: number }[];
  /** Relations whose predicate is outside the schema. */
  unknown: number;
}

export function oneSided(row: SymmetryRow): number {
  return row.forwardOnly + row.inverseOnly;
}

export function relationSymmetry(relations: readonly Relation[]): Symmetry {
  const rows: SymmetryRow[] = [];
  const oneWay: Symmetry['oneWay'] = [];
  for (const def of PREDICATES) {
    const list = relations.filter((r) => r.known && r.predicate === def.name);
    if (!list.length) continue;
    if (!def.inverse) {
      oneWay.push({ predicate: def.name, count: list.length });
      continue;
    }
    const row: SymmetryRow = { predicate: def.name, inverse: def.inverse, total: list.length, both: 0, forwardOnly: 0, inverseOnly: 0 };
    for (const r of list) {
      // Complete when every page the schema expects to declare it does (see isOneSided).
      if (!isOneSided(r)) row.both++;
      else if (r.declaredOnFrom) row.forwardOnly++;
      else row.inverseOnly++;
    }
    rows.push(row);
  }
  rows.sort((a, b) => oneSided(b) - oneSided(a) || b.total - a.total || a.predicate.localeCompare(b.predicate));
  return { rows, oneWay, unknown: relations.filter((r) => !r.known).length };
}
