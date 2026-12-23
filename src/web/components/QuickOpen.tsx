import { useEffect, useMemo, useRef, useState } from 'react';
import { useDerived } from '../app/derived.ts';
import { shortLabel } from '../app/format.ts';
import { cutAt, fromMatch, searchPages } from '../app/search.ts';
import { useStore } from '../app/store.ts';
import { KindDot } from './KindBadge.tsx';

const SHOWN = 12;

/** A text with the searched words set in bold. */
function Found({ text, query }: { text: string; query: string }) {
  return cutAt(text, query).map((part, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text, in order
    i % 2 ? <mark key={i}>{part}</mark> : part,
  );
}

/** Search box with a result list; ⌘K / Ctrl-K focuses it. */
export function QuickOpen({ compact }: { compact: boolean }) {
  const derived = useDerived();
  const select = useStore((s) => s.select);
  const askRecall = useStore((s) => s.askRecall);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const text = query.trim();
  const results = useMemo(() => (derived ? searchPages(derived.model.pages, text).slice(0, SHOWN) : []), [derived, text]);
  const recall = text !== '' && derived?.model.vault.capabilities.recall === true;
  const rows = results.length + (recall ? 1 : 0);

  const done = (): void => {
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };
  const choose = (i: number): void => {
    const match = results[i];
    if (match) select(match.page.id);
    else if (recall) askRecall(text);
    else return;
    done();
  };

  return (
    <div className="quick-open">
      <input
        ref={inputRef}
        type="search"
        className="quick-open-input"
        placeholder={derived && !compact ? `Search ${derived.model.pages.length} pages  ⌘K` : 'Search  ⌘K'}
        aria-label="Search pages"
        value={query}
        disabled={!derived}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(rows - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === 'Enter') {
            choose(active);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setQuery('');
            inputRef.current?.blur();
          }
        }}
      />
      {open && rows > 0 && (
        <ul className="quick-open-results" aria-label="Matching pages">
          {results.map(({ page, field, text: where }, i) => (
            <li key={page.id}>
              <button
                type="button"
                className={`quick-open-item${i === active ? ' active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(i)}
              >
                <KindDot kind={page.kind} />
                <span className="quick-open-stem">
                  <Found text={shortLabel(page.id)} query={text} />
                </span>
                <span className="quick-open-title">
                  {page.title === page.stem ? page.folder : field === 'title' ? <Found text={page.title} query={text} /> : page.title}
                </span>
                {(field === 'tag' || field === 'description') && (
                  <span className="quick-open-why">
                    {field === 'tag' ? '#' : ''}
                    <Found text={field === 'description' ? fromMatch(where, text) : where} query={text} />
                  </span>
                )}
              </button>
            </li>
          ))}
          {recall && (
            <li>
              <button
                type="button"
                className={`quick-open-item quick-open-recall${active === results.length ? ' active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(results.length)}
                onClick={() => choose(results.length)}
              >
                Search Recall for “{text}”
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
