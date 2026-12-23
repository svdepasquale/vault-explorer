import { beforeEach, describe, expect, it } from 'vitest';
import { cameraOf, keepCamera } from '../../src/web/app/cameras.ts';
import { DEFAULT_GRAPH, handToGraph, useStore } from '../../src/web/app/store.ts';
import { webModel } from './model.ts';

const state = () => useStore.getState();
const narrowed = () => {
  const { graph, highlight, timeCursor } = state();
  return [graph.focusDepth, highlight !== null, timeCursor !== null];
};
const recalled = { query: 'shed', ranks: { 'entities/a': [1] } };

describe('what narrows the graph', () => {
  beforeEach(() => useStore.setState({ graph: DEFAULT_GRAPH, highlight: null, timeCursor: null, region: null, selected: null }));

  it('is one thing at a time: the last one asked for', () => {
    state().updateGraph({ focusDepth: 2 });
    state().setHighlight(recalled);
    expect(narrowed()).toEqual([0, true, false]);
    state().setTimeCursor(5);
    expect(narrowed()).toEqual([0, false, true]);
    state().updateGraph({ focusDepth: 1 });
    expect(narrowed()).toEqual([1, false, false]);
  });

  it('is left with one step, which says whether there was any', () => {
    state().setHighlight(recalled);
    expect([state().widen(), ...narrowed(), state().widen()]).toEqual([true, 0, false, false, false]);
  });

  it('outlives a change of colors', () => {
    state().setHighlight(recalled);
    state().updateGraph({ colorBy: 'age' });
    expect(narrowed()).toEqual([0, true, false]);
  });
});

describe('the region panel', () => {
  it('is there again when a page opened from it is closed back to it', () => {
    state().openRegion('entities/shed');
    state().updateRegion({ tie: 'entities/attic', scroll: 120 });
    state().select('entities/lamp');
    expect(state().region).toMatchObject({ hub: 'entities/shed', tie: 'entities/attic', scroll: 120 });
    state().closePanel();
    expect([state().region, state().selected]).toEqual([null, null]);
  });
});

describe('the camera of a view that is left', () => {
  it('is forgotten when the reader is sent to other pages, but only in this vault', () => {
    const model = webModel({ pages: [] });
    useStore.setState({ model });
    for (const root of [model.vault.root, '/another/vault']) for (const view of ['2d', 'map'] as const) keepCamera(view, root, root);
    handToGraph({ dimension: 'map' });
    expect([cameraOf('map', model.vault.root), cameraOf('2d', model.vault.root)]).toEqual([null, null]);
    expect([cameraOf('map', '/another/vault'), cameraOf('2d', '/another/vault')]).toEqual(['/another/vault', '/another/vault']);
  });
});
