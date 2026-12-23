import { Fragment, useState, type ReactNode } from 'react';
import type { Page } from '../../../shared/model.ts';
import { formatBytes, formatDate, formatNumber, plural } from '../../app/format.ts';
import { PageLink } from '../../components/PageLink.tsx';
import type { AgedPage } from './issues.ts';

interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** Right after the page and always shown; the others move into the row's expansion when narrow. */
  main?: boolean;
  num?: boolean;
  /** What a click on the header sorts by, largest or latest first. */
  sort?: (row: T) => number | string;
}

/** One row per page. In a narrow view the secondary columns open under their row. */
function PageTable<T extends { page: Page }>({ label, rows, columns }: { label: string; rows: T[]; columns: Column<T>[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // Null keeps the order the rows came in.
  const [by, setBy] = useState<string | null>(null);
  const key = columns.find((c) => c.header === by)?.sort;
  const sorted = key ? [...rows].sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0)) : rows;

  const toggle = (id: string): void => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  const className = (c: Column<T>): string => `${c.main ? '' : 'is-secondary'}${c.num ? ' num' : ''}`;
  const secondary = columns.filter((c) => !c.main);
  // The detail row shows in a narrow view only: it spans what is left there, or the hidden columns would take their width.

  return (
    <table className="health-table" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">Page</th>
          {columns.map((c) => (
            <th key={c.header} scope="col" className={className(c)} aria-sort={by === c.header ? 'descending' : undefined}>
              {c.sort ? (
                <button type="button" title={`Sort by ${c.header.toLowerCase()}`} onClick={() => setBy(c.header)}>
                  {c.header}
                </button>
              ) : (
                c.header
              )}
            </th>
          ))}
          <th className="health-expand">
            <span className="health-sr-only">Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => {
          const { id } = row.page;
          const expanded = open.has(id);
          return (
            <Fragment key={id}>
              <tr>
                <td className="health-page">
                  <PageLink id={id} />
                </td>
                {columns.map((c) => (
                  <td key={c.header} className={className(c)}>
                    {c.cell(row)}
                  </td>
                ))}
                <td className="health-expand">
                  <button type="button" aria-expanded={expanded} aria-label="Details" onClick={() => toggle(id)}>
                    ›
                  </button>
                </td>
              </tr>
              {expanded && (
                <tr className="health-detail">
                  <td colSpan={columns.length - secondary.length + 2}>
                    <dl>
                      {secondary
                        .filter((c) => c.header)
                        .map((c) => (
                          <div key={c.header}>
                            <dt>{c.header}</dt>
                            <dd>{c.cell(row)}</dd>
                          </div>
                        ))}
                    </dl>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

export function StaleTable({ rows }: { rows: AgedPage[] }) {
  return (
    <PageTable
      label="Pages by time since their last update"
      rows={rows}
      columns={[
        { header: 'Untouched for', main: true, num: true, cell: (r) => plural(r.days, 'day') },
        { header: 'Status', cell: (r) => r.page.status },
        { header: 'Last update', cell: (r) => formatDate(r.page.updated) },
      ]}
    />
  );
}

const updatedOf = (page: Page): string => page.updated ?? page.git.last?.slice(0, 10) ?? '';

export function OversizedTable({ rows }: { rows: { page: Page }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.page.bytes));
  const largestFirst = [...rows].sort((a, b) => b.page.bytes - a.page.bytes || a.page.id.localeCompare(b.page.id));
  return (
    <PageTable
      label={`${formatNumber(rows.length)} oversized pages`}
      rows={largestFirst}
      columns={[
        { header: 'Size', main: true, num: true, sort: (r) => r.page.bytes, cell: (r) => formatBytes(r.page.bytes) },
        {
          header: '',
          cell: (r) => (
            <span className="health-bar" aria-hidden="true">
              <span style={{ width: `${(r.page.bytes / max) * 100}%` }} />
            </span>
          ),
        },
        { header: 'Last update', sort: (r) => updatedOf(r.page), cell: (r) => formatDate(updatedOf(r.page)) },
        { header: 'Retrieval', cell: (r) => (r.page.indexed ? 'Indexed' : 'Not indexed') },
      ]}
    />
  );
}
