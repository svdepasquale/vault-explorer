import { describe, expect, it } from 'vitest';
import type { Page, RecallCandidate } from '../../src/shared/model.ts';
import { excerptOf, graphRanks } from '../../src/web/views/recall/reading.ts';

const text = (...lines: string[]): string => lines.join('\n');

describe('recall excerpt', () => {
  it('starts under the heading of the section, past the end of the chunk before', () => {
    const chunk = text('end of the earlier part.', '', '## Setup', '', 'Run it twice.');
    expect(excerptOf(chunk, 'Setup')).toBe('Run it twice.');
  });

  it('keeps the chunk when the section heading is all that is left of it', () => {
    const chunk = text('The last words.', '', '## Next');
    expect(excerptOf(chunk, 'Next')).toBe(chunk);
  });

  it('drops the headings at the top and marks a start in mid-sentence', () => {
    expect(excerptOf(text('# Alpha', '', 'Body.'), null)).toBe('Body.');
    expect(excerptOf('and so it ends.', 'Elsewhere')).toBe('… and so it ends.');
  });

  it('lists table rows that lost their header', () => {
    const chunk = text('| one | [[a\\|b]] |', '| two | 2 |', '', 'After.');
    expect(excerptOf(chunk, null)).toBe(text('- one · [[a\\|b]]', '- two · 2', '', 'After.'));
  });

  it('leaves a whole table alone', () => {
    const table = text('| k | v |', '|---|---|', '| one | 1 |');
    expect(excerptOf(table, null)).toBe(table);
  });

  it('opens the code block a chunk starts inside', () => {
    expect(excerptOf(text('make build', '```', '', 'After.'), null)).toBe(text('```', 'make build', '```', '', 'After.'));
    const open = text('Run:', '', '```', 'make build');
    expect(excerptOf(open, null)).toBe(open);
  });
});

describe('ranks for the map', () => {
  it('keeps every rank of a page and leaves out what the vault does not have', () => {
    const candidate = (pageId: string | null): RecallCandidate => ({
      pageId,
      path: '',
      chunkId: null,
      score: null,
      bm25: null,
      line: null,
      snippet: '',
    });
    const pages = new Map([['entities/alpha', {} as Page]]);
    const list = [candidate('entities/alpha'), candidate('entities/gone'), candidate('entities/alpha'), candidate(null)];
    expect(graphRanks(list, pages)).toEqual({ 'entities/alpha': [1, 3] });
  });
});
