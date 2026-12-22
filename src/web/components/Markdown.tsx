import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createResolver } from '../../shared/resolve.ts';
import { api } from '../app/api.ts';
import { useDerived } from '../app/derived.ts';
import { createRenderer } from '../app/markdown-render.ts';
import { useStore } from '../app/store.ts';

const contentCache = new Map<string, string>();

/** Rendered body of a page, fetched on demand and refreshed with the model. */
export function PageMarkdown({ id }: { id: string }) {
  const derived = useDerived();
  const select = useStore((s) => s.select);
  const version = derived?.model.version ?? 0;
  const key = `${version}:${id}`;
  const [source, setSource] = useState<string | null>(contentCache.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const shownId = useRef(id);

  useEffect(() => {
    let alive = true;
    // Blank the text for another page only. After a new model the old text stays until the
    // refetch answers: an empty panel would lose the reader's place and selection.
    if (shownId.current !== id) {
      shownId.current = id;
      setSource(null);
      setError(null);
    }
    const cached = contentCache.get(key);
    if (cached !== undefined) {
      setSource(cached);
      setError(null);
      return;
    }
    api
      .page(id)
      .then((res) => {
        if (contentCache.size > 200) contentCache.clear();
        contentCache.set(key, res.markdown);
        if (!alive) return;
        setSource(res.markdown);
        setError(null);
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [id, key]);

  const md = useMemo(() => {
    if (!derived) return null;
    const resolver = createResolver(derived.model.pages.map((p) => p.id));
    return createRenderer((raw) => resolver(raw, id).id);
  }, [derived, id]);

  const html = useMemo(() => (md && source !== null ? md.render(source) : ''), [md, source]);

  const onClick = (e: MouseEvent<HTMLDivElement>): void => {
    const link = (e.target as HTMLElement).closest('a');
    if (!link) return;
    const page = link.matches('.wikilink[data-page]') ? link.getAttribute('data-page') : null;
    // External links open in a new tab. Any other href (`#anchor`, `notes/x.md`) would
    // replace the app's hash route or load a path the server answers with the SPA shell.
    if (!page && /^(https?|mailto):/i.test(link.getAttribute('href') ?? '')) return;
    e.preventDefault();
    if (page) select(page);
  };

  if (error) return <p className="panel-error">{error}</p>;
  if (source === null) return <p className="panel-muted">Loading…</p>;
  // Safe: markdown-it runs with html:false, so page text is escaped before it reaches the DOM.
  // The click handler only delegates for the anchors inside, which are focusable.
  return (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: markdown-it output with html:false (escaped)
    // biome-ignore lint/a11y/noStaticElementInteractions: delegated clicks for the focusable anchors inside
    // biome-ignore lint/a11y/useKeyWithClickEvents: the anchors handle Enter themselves; this only routes the click
    <div className="markdown" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
  );
}
