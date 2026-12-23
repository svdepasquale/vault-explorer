import { useEffect, useRef, useState } from 'react';
import { formatNumber, plural } from '../../app/format.ts';
import { useStore } from '../../app/store.ts';

/** Copies the checklist of the findings shown; where the clipboard is refused, hands over a selected textarea. */
export function CopyButton({ text, count }: { text: string; count: number }) {
  const isMac = useStore((s) => s.status?.platform === 'darwin');
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!manual) return;
    area.current?.focus();
    area.current?.select();
  }, [manual]);

  const copy = async (): Promise<void> => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(text);
      setManual(false);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setManual(true);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn btn-primary health-copy"
        disabled={!count}
        title="Copy the findings shown as a Markdown checklist, to paste to Claude"
        onClick={() => void copy()}
      >
        {copied ? 'Copied ✓' : `Copy ${formatNumber(count)} for Claude`}
      </button>
      <span className="health-sr-only" aria-live="polite">
        {copied ? `Copied ${plural(count, 'finding')} to the clipboard` : ''}
      </span>
      {manual && (
        <div className="card health-copy-fallback">
          <p className="section-note">
            The clipboard is not available here. The checklist below is selected: press {isMac ? '⌘C' : 'Ctrl+C'} to copy it.
          </p>
          <textarea
            ref={area}
            className="health-copy-text"
            readOnly
            value={text}
            rows={Math.min(14, count + 3)}
            aria-label="Checklist for Claude"
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" className="btn btn-small" onClick={() => setManual(false)}>
            Close
          </button>
        </div>
      )}
    </>
  );
}
