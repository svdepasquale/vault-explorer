import type { Page } from '../../shared/model.ts';

/** Where a search was found: the result list says it when it is not the page's name. */
export type MatchField = 'name' | 'title' | 'tag' | 'description';

export interface Match {
  page: Page;
  score: number;
  field: MatchField;
  /** The text it was found in: the shorter it is, the more of it the search covers. */
  text: string;
}

type Found = Omit<Match, 'page'>;

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
const startsWord = (text: string, q: string): boolean => wordsOf(text).some((w) => w.startsWith(q));

/** Whole names, then the starts of words, and only then the inside of a word. */
function find(page: Page, q: string): Found | null {
  const stem = page.stem.toLowerCase();
  const found = (score: number, field: MatchField, text: string): Found => ({ score, field, text });
  if (stem === q) return found(100, 'name', page.stem);
  if (stem.startsWith(q)) return found(90, 'name', page.stem);
  if (startsWord(stem, q)) return found(80, 'name', page.stem);
  const exact = page.tags.find((t) => t.toLowerCase() === q);
  if (exact !== undefined) return found(80, 'tag', exact);
  const started = page.tags.find((t) => startsWord(t, q));
  if (started !== undefined) return found(70, 'tag', started);
  const description = page.description ?? '';
  if (startsWord(page.title, q) || page.title.toLowerCase().startsWith(q)) return found(60, 'title', page.title);
  if (startsWord(description, q)) return found(60, 'description', description);
  if (page.id.toLowerCase().includes(q)) return found(30, 'name', page.stem);
  if (page.title.toLowerCase().includes(q)) return found(30, 'title', page.title);
  return description.toLowerCase().includes(q) ? found(30, 'description', description) : null;
}

/** The pages a search finds, best first. Every word has to be there, and the weakest one places the page. */
export function searchPages(pages: readonly Page[], query: string): Match[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = wordsOf(q).filter(Boolean);
  const matches = pages.flatMap((page): Match[] => {
    const whole = find(page, q);
    const parts = words.map((word) => find(page, word));
    const weakest = parts.every((part) => part !== null) ? parts.sort((a, b) => a.score - b.score)[0] : undefined;
    const best = whole && (!weakest || whole.score >= weakest.score) ? whole : weakest;
    return best ? [{ page, ...best }] : [];
  });
  const updated = (page: Page): string => page.updated ?? page.git.last ?? '';
  return matches.sort(
    (a, b) =>
      b.score - a.score ||
      a.text.length - b.text.length ||
      updated(b.page).localeCompare(updated(a.page)) ||
      a.page.id.localeCompare(b.page.id),
  );
}

/** A long text from a little before the place that was found, or the line that shows it would end first. */
export function fromMatch(text: string, query: string, before = 24): string {
  const lower = text.toLowerCase();
  const places = [query.trim().toLowerCase(), ...wordsOf(query)].filter(Boolean).flatMap((q) => {
    const start = [...lower.matchAll(/[\p{L}\p{N}]+/gu)].find((m) => lower.startsWith(q, m.index))?.index;
    return start ?? lower.indexOf(q);
  });
  const at = places.find((i) => i >= 0) ?? 0;
  if (at <= before) return text;
  const space = text.indexOf(' ', at - before);
  return `…${text.slice(space >= 0 && space < at ? space + 1 : at)}`;
}

/** A text cut where the search was found, the found parts at the odd places. */
export function cutAt(text: string, query: string): string[] {
  const words = wordsOf(query.trim()).filter(Boolean);
  if (words.length === 0) return [text];
  return text.split(new RegExp(`(${words.sort((a, b) => b.length - a.length).join('|')})`, 'giu'));
}
