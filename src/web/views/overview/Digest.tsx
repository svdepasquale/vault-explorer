import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { HotSection, HotSummary } from '../../../shared/model.ts';
import { createResolver } from '../../../shared/resolve.ts';
import { useDerived } from '../../app/derived.ts';
import { useStore } from '../../app/store.ts';
import { openThreads } from '../../app/threads.ts';
import { createInlineRenderer } from './inline.ts';

const FIRST = 5;

/** One bullet, clamped to two lines; the toggle appears only when the text really overflows. */
function HotItemView({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger to re-measure the clamped text
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = (): void => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [html, open]);

  return (
    <li className="overview-item">
      {/* Safe: markdown-it runs with html:false, so item text is escaped before it reaches the DOM. */}
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: markdown-it output with html:false (escaped) */}
      <div ref={ref} className={`markdown overview-item-text${open ? '' : ' is-clamped'}`} dangerouslySetInnerHTML={{ __html: html }} />
      {(overflows || open) && (
        <button
          type="button"
          className={`overview-item-more${open ? '' : ' is-overlay'}`}
          aria-expanded={open}
          aria-label={open ? 'Show less' : 'Show the whole item'}
          onClick={() => setOpen(!open)}
        >
          {open ? 'less' : '… more'}
        </button>
      )}
    </li>
  );
}

function DigestSection({ section, render }: { section: HotSection; render: (text: string) => string }) {
  const [all, setAll] = useState(false);
  const items = all ? section.items : section.items.slice(0, FIRST);
  return (
    <section className="view-section" aria-label={section.title}>
      <h2 className="section-title">
        {section.title} <span className="count">{section.items.length}</span>
      </h2>
      <div className="card overview-box">
        <ul className="overview-list">
          {items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: hot.md items in file order; the text alone may repeat
            <HotItemView key={`${i}:${item.text}`} html={render(item.text)} />
          ))}
        </ul>
        {section.items.length > FIRST && (
          <button type="button" className="btn-link overview-all" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${section.items.length}`}
          </button>
        )}
      </div>
    </section>
  );
}

/** What hot.md says is going on: open threads on the left, active projects and recent events beside them. */
export function Digest({ hot }: { hot: HotSummary }) {
  const derived = useDerived();

  const render = useMemo(() => {
    if (!derived) return null;
    const resolver = createResolver(derived.model.pages.map((p) => p.id));
    // Resolve from hot.md, as the server does, so ambiguous stems pick the same page.
    return createInlineRenderer((raw) => resolver(raw, hot.id).id);
  }, [derived, hot.id]);

  const threads = openThreads(hot);
  const left = threads?.items.length ? threads : null;
  const right = ['active projects', 'recent'].flatMap((name) => {
    const section = hot.sections.find((s) => s.title.toLowerCase().startsWith(name));
    return section?.items.length ? [section] : [];
  });

  const onClick = (e: MouseEvent<HTMLDivElement>): void => {
    const link = (e.target as HTMLElement).closest('a');
    if (!link) return;
    const page = link.matches('.wikilink[data-page]') ? link.getAttribute('data-page') : null;
    // External links open in a new tab. Any other href (`#anchor`, `notes/x.md`) would
    // replace the app's hash route or load a path the server answers with the SPA shell.
    if (!page && /^(https?|mailto):/i.test(link.getAttribute('href') ?? '')) return;
    e.preventDefault();
    if (page) useStore.getState().select(page);
  };

  if (!left && !right.length) {
    return <p className="section-note">hot.md has no list under Open threads, Active projects or Recent.</p>;
  }
  if (!render) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: delegated clicks for the focusable wikilink anchors inside
    <div className={`overview-digest${left && right.length ? ' has-two' : ''}`} onClick={onClick}>
      {left && <DigestSection section={left} render={render} />}
      {right.length > 0 && (
        <div className="overview-aside">
          {right.map((section) => (
            <DigestSection key={section.title} section={section} render={render} />
          ))}
        </div>
      )}
    </div>
  );
}
