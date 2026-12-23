import { describe, expect, it } from 'vitest';
import {
  type Box,
  boxInside,
  breakName,
  breakText,
  clip,
  type Leader,
  nameLayouts,
  type Obstacle,
  overlaps,
  placeLabels,
  splitDate,
} from '../../src/web/views/graph/labels.ts';
import { levelAt } from '../../src/web/views/graph/map-look.ts';

/** Ten pixels a letter. */
const measure = (text: string): number => 10 * text.length;

describe('names on the map', () => {
  it('break after their hyphens only', () => {
    expect(breakName('garden-tool-shed', 110, 3, '', measure)).toEqual(['garden-', 'tool-shed']);
    expect(breakName('garden-tool-shed', 60, 3, '', measure)).toBeNull();
    expect(breakName('garden-tool-shed', 70, 2, '', measure)).toBeNull();
  });

  it('carry the date of a dated page under them', () => {
    expect(splitDate('2026-01-02-review')).toEqual({ name: 'review', date: '02 Jan 2026' });
    expect(splitDate('garden-2026')).toEqual({ name: 'garden-2026', date: null });
    expect(nameLayouts('2026-01-02-review', false, measure).every((l) => l.date === '02 Jan 2026')).toBe(true);
    expect(nameLayouts('2026-01-02-review', true, measure).at(-1)?.date).toBeNull();
  });

  it('come in one, two and three lines, each as narrow as it gets', () => {
    expect(nameLayouts('garden-tool-shed', false, measure).map((l) => [l.lines.length, l.w])).toEqual([
      [1, 160],
      [2, 90],
      [3, 70],
    ]);
  });
});

describe('placeLabels', () => {
  const frame = { x: 0, y: 0, w: 200, h: 100 };
  const box = (x: number, y = 10) => ({ x, y, w: 50, h: 20 });

  it('serves the first label first, and leaves out one without a free spot', () => {
    const placed = placeLabels(
      [
        { key: 'a', spots: () => [box(10)] },
        { key: 'b', spots: () => [box(30), box(100)] },
        { key: 'c', spots: () => [box(20), box(170)] },
      ],
      [],
      frame,
    );
    expect([...placed]).toEqual([
      ['a', box(10)],
      ['b', box(100)],
    ]);
  });

  it('keeps clear of the cards, and of the dots of others', () => {
    const put = (label: { own: string; pushes?: boolean; halo?: number }, ...spots: number[]) =>
      placeLabels(
        [{ key: 'n', ...label, spots: () => spots.map((x) => box(x)) }],
        [{ boxes: [box(10)] }, { boxes: [box(80)], of: 'entities/a' }],
        frame,
      ).get('n')?.x;
    expect(put({ own: 'entities/b' }, 20, 90, 140)).toBe(140);
    expect(put({ own: 'entities/b' }, 20, 90)).toBeUndefined();
    expect(put({ own: 'entities/a' }, 90, 140)).toBe(90);
    // The halo counts as the text does.
    expect(put({ own: 'entities/b', halo: 2 }, 131, 140)).toBe(140);
    // A dot that cannot step aside is not covered, whoever asks.
    expect(put({ own: 'entities/b', pushes: true }, 20, 90)).toBeUndefined();
  });

  it('moves a dot aside only for a label that may, when no spot is free, and for good', () => {
    const run = (pushes: boolean, ...spots: number[]) => {
      const dot: Obstacle = {
        boxes: [box(80)],
        of: 'entities/a',
        dodge: (texts) => (texts.some((t) => overlaps(t, box(80, 60))) ? null : { at: [80, 60], boxes: [box(80, 60)] }),
      };
      const placed = placeLabels(
        [
          { key: 'n', pushes, spots: () => spots.map((x) => box(x)) },
          { key: 'late', spots: () => [box(80, 60)] },
        ],
        [dot],
        frame,
      );
      return { x: placed.get('n')?.x, late: placed.has('late'), at: dot.at };
    };
    expect(run(false, 90)).toEqual({ x: undefined, late: true, at: undefined });
    expect(run(true, 90)).toEqual({ x: 90, late: false, at: [80, 60] });
    expect(run(true, 90, 140)).toEqual({ x: 140, late: true, at: undefined });
  });

  it('draws no line past the dot of another, nor through a text', () => {
    const line = (spot: Box): Leader => [
      [0, 20],
      [spot.x, 20],
    ];
    const put = (obstacles: Obstacle[], ...before: Box[]) =>
      placeLabels(
        [...before.map((b, i) => ({ key: `b${i}`, spots: () => [b] })), { key: 'n', line, spots: () => [box(140)] }],
        obstacles,
        frame,
      ).has('n');
    expect(put([])).toBe(true);
    expect(put([{ boxes: [{ x: 60, y: 16, w: 8, h: 8 }], of: 'entities/a' }])).toBe(false);
    expect(put([{ boxes: [{ x: 60, y: 30, w: 8, h: 8 }], of: 'entities/a' }])).toBe(true);
    expect(put([], box(40))).toBe(false);
  });

  it('writes only so many of the counted ones', () => {
    const labels = [0, 50, 100].map((x) => ({ key: `n${x}`, spots: () => [box(x + 5)], counted: x > 0 }));
    expect([...placeLabels(labels, [], frame, { gap: 0, most: 1 }).keys()]).toEqual(['n0', 'n50']);
  });
});

describe('a label that would say the same as another', () => {
  it('is left out only when the other one is there', () => {
    const frame = { x: 0, y: 0, w: 200, h: 100 };
    const page = { key: 'entities/shed', spots: () => [{ x: 0, y: 50, w: 50, h: 20 }], unless: 'region 1' };
    const title = (x: number) => ({ key: 'region 1', spots: () => [{ x, y: 0, w: 50, h: 20 }] });
    expect([...placeLabels([title(0), page], [], frame).keys()]).toEqual(['region 1']);
    expect([...placeLabels([title(500), page], [], frame).keys()]).toEqual(['entities/shed']);
  });
});

describe('what the map writes at a scale', () => {
  it('is the regions while the map is seen whole, however large the window', () => {
    expect([levelAt(1.1, 'vault', 1.1), levelAt(1.7, 'vault', 1.1), levelAt(5, 'vault', 1.1)]).toEqual(['vault', 'region', 'page']);
    expect([levelAt(1.8, 'vault', 1.8), levelAt(2.7, 'vault', 1.8), levelAt(1.8, 'region', 1.8)]).toEqual(['vault', 'region', 'vault']);
    // A few pages, each with a cell as wide as a name.
    expect(levelAt(4, 'vault', 4)).toBe('region');
  });
});

describe('text in a cell', () => {
  const cell: [number, number][] = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ];

  it('breaks at spaces', () => {
    expect(breakText('a shed in the garden', 90, '', measure)).toEqual(['a shed in', 'the', 'garden']);
    expect(breakText('at (shed.example.org) now', 90, '', measure)).toEqual(['at', '(shed.exa', 'mple.org)', 'now']);
  });

  it('has to lie inside with its margin', () => {
    expect(boxInside(cell, { x: 10, y: 10, w: 80, h: 80 }, 5)).toBe(true);
    expect(boxInside(cell, { x: 10, y: 10, w: 80, h: 80 }, 15)).toBe(false);
  });

  it('sees the part of the cell that is on screen', () => {
    const part = clip(cell, { x: 50, y: -10, w: 500, h: 60 });
    expect([Math.min(...part.map((p) => p[0])), Math.max(...part.map((p) => p[1]))]).toEqual([50, 50]);
    expect(clip(cell, { x: 200, y: 0, w: 50, h: 50 })).toEqual([]);
  });
});
