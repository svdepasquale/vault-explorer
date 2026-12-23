import type { PageContentResponse } from '../../shared/model.ts';

/** The heading a line of a page's file stands under, without its marks; null above the first one. */
export function sectionAt({ markdown, firstLine }: PageContentResponse, line: number): string | null {
  let heading: string | null = null;
  let fence: string | null = null;
  for (const text of markdown.split('\n').slice(0, Math.max(0, line - firstLine + 1))) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    if (mark && (fence === null || (mark.startsWith(fence) && text.trim() === mark))) fence = fence === null ? mark : null;
    else if (fence === null) heading = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(text)?.[1] ?? heading;
  }
  return heading;
}
