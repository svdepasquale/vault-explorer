import { describe, expect, it } from 'vitest';
import { cutAt, fromMatch, searchPages } from '../../src/web/app/search.ts';
import { webPage } from './model.ts';

const pages = [
  webPage('meta/profile/feedback-tone'),
  webPage('meta/profile/feedback-links'),
  webPage('entities/backdoor'),
  webPage('entities/garden-backlog'),
  webPage('entities/shed', { tags: ['backup'] }),
  webPage('entities/attic', { description: 'Where the back copies are kept' }),
  webPage('entities/kitchen', { title: 'Kitchen and pantry' }),
];
const found = (q: string): string[] => searchPages(pages, q).map((m) => m.page.stem);

describe('searchPages', () => {
  it('puts the starts of words, tags and descriptions before the inside of a word', () => {
    expect(found('back')).toEqual(['backdoor', 'garden-backlog', 'shed', 'attic', 'feedback-tone', 'feedback-links']);
  });

  it('says where it was found', () => {
    expect(searchPages(pages, 'backup')).toMatchObject([{ field: 'tag', text: 'backup' }]);
  });

  it('wants every word of the query', () => {
    expect(found('pantry kitchen')).toEqual(['kitchen']);
    expect(found('pantry shed')).toEqual([]);
  });

  it('puts the shorter of two level names first, then the page updated last', () => {
    const level = [
      webPage('entities/lamp-a', { updated: '2026-01-01' }),
      webPage('entities/lamp-b', { updated: '2026-02-01' }),
      webPage('entities/lamp-shade'),
    ];
    expect(searchPages(level, 'lamp').map((m) => m.page.stem)).toEqual(['lamp-b', 'lamp-a', 'lamp-shade']);
  });

  it('finds nothing for an empty query', () => {
    expect(found('  ')).toEqual([]);
  });
});

describe('cutAt', () => {
  it('keeps the text and sets the found parts apart', () => {
    expect(cutAt('Backup of the back door', 'back')).toEqual(['', 'Back', 'up of the ', 'back', ' door']);
    expect(cutAt('garden', '(')).toEqual(['garden']);
  });
});

describe('fromMatch', () => {
  it('starts a long text a little before what was found, at a word', () => {
    const text = 'The feedback of the neighbours on the garden, and where the backup of the plans is kept';
    expect(fromMatch(text, 'back')).toBe('…garden, and where the backup of the plans is kept');
    expect(fromMatch(text, 'feed')).toBe(text);
    expect(fromMatch(text, 'zzz')).toBe(text);
  });
});
