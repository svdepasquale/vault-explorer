import { describe, expect, it } from 'vitest';
import { createRenderer } from '../../src/web/app/markdown-render.ts';
import { createInlineRenderer } from '../../src/web/views/overview/inline.ts';

const render = (src: string, resolve: (raw: string) => string | null = (raw) => raw) => createRenderer((raw) => resolve(raw)).render(src);

describe('page body renderer', () => {
  it('escapes raw HTML in the body', () => {
    const html = render('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('renders a javascript: target as plain text, never as a link', () => {
    const html = render('[x](javascript:alert(1))');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('href=');
    expect(html).toContain('[x](javascript:alert(1))');
  });

  it('keeps a quote inside the wikilink attributes', () => {
    const html = render('[[page]]', () => 'x" onmouseover="alert(1)');
    expect(html).toContain('data-page="x&quot; onmouseover=&quot;alert(1)"');
    expect(html).not.toContain('onmouseover="alert(1)"');
  });

  it('keeps a quote in the unresolved-wikilink title', () => {
    const html = render('[[a" onmouseover="alert(1)]]', () => null);
    expect(html).toContain('title="No page named a&quot; onmouseover=&quot;alert(1)"');
    expect(html).not.toContain('onmouseover="alert(1)"');
  });

  it('escapes a wikilink alias in the label', () => {
    const html = render('[[page|<b>alias</b>]]', () => 'page');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;alias&lt;/b&gt;');
  });

  it('turns a `[!type]` blockquote into a callout with the marker stripped', () => {
    const html = render('> [!warning] t');
    expect(html).toContain('class="callout callout-warning"');
    expect(html).toContain('data-callout="warning"');
    expect(html).not.toContain('[!warning]');
    expect(html).toContain('>t</p>');
  });

  it('opens an external link in a new tab with a clean opener', () => {
    const html = render('[x](https://example.com/a)');
    expect(html).toContain('href="https://example.com/a"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('gives a table a box to scroll in, and its rows their line', () => {
    const html = render('| a | b |\n|---|---|\n| 1 | 2 |\n');
    expect(html).toMatch(/^<div class="table-scroll"><table data-line="0">/);
    expect(html.trim()).toMatch(/<\/table>\s*<\/div>$/);
    expect(html).toContain('<tr data-line="2">');
  });
});

describe('hot.md bullet renderer', () => {
  it('escapes the same way as the page renderer, without wrapping in a paragraph', () => {
    const html = createInlineRenderer(() => null)('<script>x</script> [[a"b|<i>]]');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<i>');
    expect(html).toContain('title="No page named a&quot;b"');
    expect(html).not.toContain('<p>');
  });
});
