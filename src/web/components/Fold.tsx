import { type ReactNode, useState } from 'react';

/** A section closed until asked for; its content is not built before the first opening. */
export function Fold({ title, note, open = false, children }: { title: ReactNode; note?: ReactNode; open?: boolean; children: ReactNode }) {
  const [built, setBuilt] = useState(open);
  return (
    <details className="fold" open={open || undefined} onToggle={(e) => e.currentTarget.open && setBuilt(true)}>
      <summary className="fold-head">
        <span className="section-title">{title}</span>
        {note && <span className="section-note">{note}</span>}
      </summary>
      {built && <div className="fold-body">{children}</div>}
    </details>
  );
}
