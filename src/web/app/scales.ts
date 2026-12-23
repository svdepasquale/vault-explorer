import type { Page, RecallUsage } from '../../shared/model.ts';
import type { Derived } from './derived.ts';

/** Color modes that measure something: the same four levels for all three, so that darker or brighter always means more. */
export type Scale = 'activity' | 'age' | 'recalled';

/** What each level stands for, weakest first, matching `Palette.levels`. */
export const SCALE_LEVELS: Record<Scale, readonly string[]> = {
  activity: ['0 commits', '1–2 commits', '3–9 commits', '10+ commits'],
  age: ['90+ days ago', '30–89 days ago', '7–29 days ago', 'Last 7 days'],
  recalled: ['0 prompts', '1–2 prompts', '3–9 prompts', '10+ prompts'],
};

export const isScale = (mode: string): mode is Scale => mode in SCALE_LEVELS;

const countLevel = (n: number): number => (n >= 10 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0);
export const ageLevel = (days: number): number => (days < 7 ? 3 : days < 30 ? 2 : days < 90 ? 1 : 0);

/** The level of a page, 0-3; null when nothing says (a page without any date). */
export function levelOf(scale: Scale, page: Page, derived: Derived, usage: RecallUsage | null): number | null {
  if (scale === 'activity') return countLevel(derived.recentCommits(page));
  if (scale === 'recalled') return countLevel(usage?.pages[page.id] ?? 0);
  const days = derived.ageDays(page);
  return days === null ? null : ageLevel(days);
}
