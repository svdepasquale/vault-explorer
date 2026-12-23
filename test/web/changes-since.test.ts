import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Commit, CommitChange } from '../../src/shared/model.ts';
import { derive } from '../../src/web/app/derived.ts';
import type { SeenMark } from '../../src/web/app/seen.ts';
import { followRenames } from '../../src/web/views/timeline/changes.ts';
import { SinceVisit } from '../../src/web/views/timeline/SinceVisit.tsx';
import { link, webModel, webPage } from './model.ts';

const commit = (day: number, changes: CommitChange[] = []): Commit => ({
  hash: `c${day}`,
  date: `2026-03-0${day}T10:00:00+01:00`,
  subject: `day ${day}`,
  changes,
});
const seen: SeenMark = { hash: 'c1', date: '2026-03-01T10:00:00+01:00' };

function section(mark: SeenMark | null, ...ids: string[]): string {
  const changes = ids.map((id): CommitChange => ({ status: 'M', id }));
  const derived = derive(
    webModel({
      pages: [webPage('entities/a'), webPage('entities/b'), webPage('entities/alone'), webPage('hot', { type: 'meta', kind: 'nav' })],
      links: [link('entities/a', 'entities/b', null), link('hot', 'entities/alone', null)],
      commits: [commit(1), ...(ids.length ? [commit(2, changes)] : [])],
    }),
  );
  return renderToStaticMarkup(createElement(SinceVisit, { derived, touches: followRenames(derived.model.commits), seen: mark }));
}

const button = (html: string): string => html.match(/<button[^>]*>Show on map/)?.[0] ?? '';

describe('since the last visit', () => {
  it('counts on the button only the pages the map draws', () => {
    expect(button(section(seen, 'entities/a', 'hot'))).toContain('the 1 page created or changed');
    expect(button(section(seen, 'entities/a', 'hot'))).not.toContain('disabled');
  });

  it('turns the button off when none of them would light up', () => {
    expect(button(section(seen, 'hot'))).toContain('disabled=""');
    // Linked only by a navigation page: it has no cell.
    expect(button(section(seen, 'entities/alone'))).toContain('disabled=""');
    expect(button(section(seen, 'hot'))).toContain('No page changed since');
  });

  it('says that nothing is marked, or that nothing is new', () => {
    expect(section(null, 'entities/a')).toContain('No visit is marked yet');
    expect(section(seen)).toContain('Nothing new since');
  });
});
