import { lazy, Suspense, useEffect } from 'react';
import { PagePanel } from '../components/PagePanel.tsx';
import { TopBar } from '../components/TopBar.tsx';
import { VaultPicker } from '../components/VaultPicker.tsx';
import { VIEW_COMPONENTS } from '../views/registry.ts';
import { subscribeModelVersions } from './api.ts';
import { hashUpdate, parseHash } from './route.ts';
import { useStore } from './store.ts';
import { useThemeAttribute } from './theme.ts';

// It comes with the map's geometry, which the other views do without.
const RegionPanel = lazy(() => import('../views/graph/RegionPanel.tsx'));

/** Keep view + selected page in the URL hash, so back/forward and reloads work. */
function useHashRoute(): void {
  const view = useStore((s) => s.view);
  const selected = useStore((s) => s.selected);

  useEffect(() => {
    const apply = (): void => {
      const { view: v, page } = parseHash(window.location.hash);
      useStore.setState({ view: v, selected: page });
    };
    apply();
    window.addEventListener('hashchange', apply);
    window.addEventListener('popstate', apply);
    return () => {
      window.removeEventListener('hashchange', apply);
      window.removeEventListener('popstate', apply);
    };
  }, []);

  // Read the store, not this render's values: on mount the effect above has just set the
  // state from the hash, and this render still holds the defaults (a deep link would push
  // a stray `#/graph` entry before itself).
  // biome-ignore lint/correctness/useExhaustiveDependencies: view and selected are the triggers; the values come from the store
  useEffect(() => {
    const state = useStore.getState();
    const update = hashUpdate(window.location.hash, state.view, state.selected);
    if (update?.mode === 'push') window.history.pushState(null, '', update.hash);
    else if (update) window.history.replaceState(null, '', update.hash);
  }, [view, selected]);
}

/** Initial status + live model updates pushed by the server. */
function useLiveModel(): void {
  const refresh = useStore((s) => s.refresh);
  useEffect(() => {
    void refresh();
    return subscribeModelVersions(
      (version) => {
        const { status, model } = useStore.getState();
        if (!model || version !== model.version || version !== status?.modelVersion) void refresh();
      },
      (connected) => useStore.setState({ connected }),
    );
  }, [refresh]);
}

export function App() {
  useThemeAttribute();
  useHashRoute();
  useLiveModel();

  const status = useStore((s) => s.status);
  const model = useStore((s) => s.model);
  const view = useStore((s) => s.view);
  const selected = useStore((s) => s.selected);
  const pickerOpen = useStore((s) => s.pickerOpen);
  const place = useStore((s) => s.region);
  const mapped = useStore((s) => s.view === 'graph' && s.graph.dimension === 'map');
  const loadError = useStore((s) => s.loadError);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const state = useStore.getState();
      if (state.pickerOpen) state.setPickerOpen(false);
      else if (state.view === 'graph' && state.widen()) return;
      else state.closePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const View = VIEW_COMPONENTS[view];
  const region = selected === null && mapped ? place : null;
  const noVault = status !== null && !status.vault;

  return (
    <div className="app">
      <TopBar />
      <main className="app-main">
        {status === null && !loadError && <div className="app-empty">Connecting…</div>}
        {loadError && !model && !noVault && (
          <div className="app-empty">
            <p className="app-empty-title">The vault could not be loaded</p>
            <p className="app-empty-detail">{loadError}</p>
            <button type="button" className="btn" onClick={() => useStore.getState().setPickerOpen(true)}>
              Choose another vault
            </button>
          </div>
        )}
        {noVault && <VaultPicker inline />}
        {model && (
          <div className={`app-content${selected || region ? ' with-panel' : ''}`}>
            <section className="app-view" aria-label={view}>
              <Suspense fallback={<div className="app-empty">Loading view…</div>}>
                <View />
              </Suspense>
            </section>
            {selected && <PagePanel id={selected} />}
            {region && (
              <Suspense fallback={<aside className="panel" />}>
                <RegionPanel place={region} />
              </Suspense>
            )}
          </div>
        )}
      </main>
      {pickerOpen && !noVault && <VaultPicker />}
    </div>
  );
}
