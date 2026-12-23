import markdownit, { type MarkdownIt } from 'markdown-it';
import { parseWikilinkInner } from '../../shared/wikilink.ts';

export type Resolve = (raw: string) => string | null;

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * markdown-it with raw HTML disabled (the body is escaped), plus:
 * `[[wikilinks]]` resolved against the vault, `> [!type]` callouts, and
 * external links opening in a new tab.
 */
export function createRenderer(resolve: Resolve): MarkdownIt {
  const md = markdownit({ html: false, linkify: true, typographer: false });

  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const start = state.pos;
    const embed = state.src.charCodeAt(start) === 0x21; /* ! */
    const open = embed ? start + 1 : start;
    if (state.src.charCodeAt(open) !== 0x5b || state.src.charCodeAt(open + 1) !== 0x5b) return false;
    const close = state.src.indexOf(']]', open + 2);
    if (close < 0) return false;
    const inner = state.src.slice(open + 2, close);
    if (!inner || inner.includes('\n') || inner.includes('[')) return false;
    const parsed = parseWikilinkInner(inner);
    if (!parsed) return false;
    if (!silent) {
      const token = state.push('wikilink', '', 0);
      token.meta = { ...parsed, embed, id: parsed.target ? resolve(parsed.target) : null };
    }
    state.pos = close + 2;
    return true;
  });

  md.renderer.rules['wikilink'] = (tokens, idx) => {
    const meta = tokens[idx]?.meta as { target: string; anchor: string | null; alias: string | null; id: string | null };
    const text = escapeHtml(
      meta.alias ?? (meta.anchor && !meta.target ? `#${meta.anchor}` : meta.target + (meta.anchor ? ` › ${meta.anchor}` : '')),
    );
    if (!meta.target) return `<span class="wikilink anchor">${text}</span>`;
    if (!meta.id) return `<span class="wikilink unresolved" title="No page named ${escapeHtml(meta.target)}">${text}</span>`;
    return `<a class="wikilink" href="#" data-page="${escapeHtml(meta.id)}" title="${escapeHtml(meta.id)}">${text}</a>`;
  };

  // Obsidian-style callouts: a blockquote whose first line is `[!type]`.
  md.core.ruler.after('inline', 'callouts', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i]?.type !== 'blockquote_open') continue;
      const inline = tokens[i + 2];
      if (tokens[i + 1]?.type !== 'paragraph_open' || inline?.type !== 'inline') continue;
      const m = /^\[!([\w-]+)\][+-]?\s*/.exec(inline.content);
      if (!m?.[1]) continue;
      tokens[i]?.attrJoin('class', `callout callout-${m[1].toLowerCase()}`);
      tokens[i]?.attrSet('data-callout', m[1].toLowerCase());
      const first = inline.children?.[0];
      if (first?.type === 'text') first.content = first.content.replace(/^\[![\w-]+\][+-]?\s*/, '');
    }
  });

  // Every block says the line it starts at (0-based), so that a passage can be found in the text.
  md.core.ruler.push('source-lines', (state) => {
    for (const token of state.tokens) if (token.map && token.nesting >= 0) token.attrSet('data-line', String(token.map[0]));
  });

  // A wide table scrolls in a box of its own.
  md.renderer.rules['table_open'] = (tokens, idx, options, _env, self) =>
    `<div class="table-scroll">${self.renderToken(tokens, idx, options)}`;
  md.renderer.rules['table_close'] = (tokens, idx, options, _env, self) => `${self.renderToken(tokens, idx, options)}</div>`;

  const defaultLinkOpen = md.renderer.rules['link_open'] ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules['link_open'] = (tokens, idx, options, env, self) => {
    const href = String(tokens[idx]?.attrGet('href') ?? '');
    if (/^https?:\/\//i.test(href)) {
      tokens[idx]?.attrSet('target', '_blank');
      tokens[idx]?.attrSet('rel', 'noopener noreferrer');
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  return md;
}
