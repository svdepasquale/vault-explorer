import { createRenderer, type Resolve } from '../../app/markdown-render.ts';

/**
 * Inline markdown for one-line items (hot.md bullets): the page body renderer in
 * src/web/app/markdown-render.ts, run through `renderInline` so nothing is wrapped
 * in a paragraph. Raw HTML stays escaped, `[[wikilinks]]` resolve the same way.
 */
export function createInlineRenderer(resolve: Resolve): (text: string) => string {
  const md = createRenderer(resolve);
  return (text) => md.renderInline(text);
}
