import { create } from 'zustand';
import type { Page, PageKind, StatusResponse, VaultModel } from '../../shared/model.ts';
import { api, ApiFailure } from './api.ts';
import { forgetCameras } from './cameras.ts';
import type { SeenMark } from './seen.ts';

export const VIEWS = [
  { id: 'graph', label: 'Explore' },
  { id: 'timeline', label: 'Changes' },
  { id: 'overview', label: 'Overview' },
  { id: 'health', label: 'Health' },
  { id: 'recall', label: 'Recall' },
] as const;
export type ViewId = (typeof VIEWS)[number]['id'];
export const isViewId = (v: string): v is ViewId => VIEWS.some((x) => x.id === v);

export type ThemePreference = 'system' | 'light' | 'dark';
export type ColorMode = 'kind' | 'activity' | 'age' | 'recalled' | 'emphasis';
export const EMPHASIS_FIELDS = ['tag', 'status'] as const;
export type EmphasisField = (typeof EMPHASIS_FIELDS)[number];

export interface GraphSettings {
  /** 2D graph (sigma), 3D force graph (three.js), or the map: pages grouped by their links into regions. */
  dimension: '2d' | '3d' | 'map';
  /** 3D only: 'classic' solid spheres, or 'galaxy' glowing stars on a dark field. */
  look: 'classic' | 'galaxy';
  /** 'hover': names only for the hovered/selected page and its neighbours; 'always': density-limited labels everywhere. */
  labels: 'hover' | 'always';
  colorBy: ColorMode;
  emphasis: { field: EmphasisField; value: string | null };
  showBodyLinks: boolean;
  showRelations: boolean;
  /** Pages with `index: false` (archived, superseded). */
  showArchived: boolean;
  /** Paint one-sided typed relations in the warning color. */
  showAsymmetric: boolean;
  /** Kinds toggled off in the legend; navigation pages start hidden. */
  hiddenKinds: PageKind[];
  /** Only typed edges of this predicate (body links hidden), or null for all. */
  predicate: string | null;
  /** 0 = whole graph; 1..3 = neighbourhood of the selected page. */
  focusDepth: number;
}

/** Whether the legend or the archive filter keeps a page off the graph. */
export const hiddenOnGraph = (page: Page, graph: GraphSettings): boolean =>
  graph.hiddenKinds.includes(page.kind) || (!page.indexed && !graph.showArchived && page.kind !== 'nav');

/**
 * Pages lit over the graph while the rest is faded: the hits of a recall query, as page id → the
 * ranks (1-based) of its passages, or the pages changed since the last visit, which are not ranked.
 */
export type Highlight = { query: string; ranks: Record<string, number[]> } | { since: SeenMark };

/** The region open in the panel, and how far its reader got: a page opened from it leads back here. */
export interface RegionPlace {
  /** The page it is named after: regions have no lasting number. */
  hub: string;
  /** Hub of the tied region whose links are listed, and the pair of pages pointed at in that list. */
  tie: string | null;
  pair: [string, string] | null;
  /** Every pair, and every page, instead of the first ones. */
  allPairs: boolean;
  allPages: boolean;
  scroll: number;
}

/** A passage to show in the page panel: a line of the page's file. */
export interface Passage {
  id: string;
  line: number;
}

interface AppState {
  status: StatusResponse | null;
  model: VaultModel | null;
  loadError: string | null;
  /** False while the event stream is down: the server was stopped, and the model on screen gets no updates. */
  connected: boolean;
  view: ViewId;
  selected: string | null;
  theme: ThemePreference;
  graph: GraphSettings;
  highlight: Highlight | null;
  /** Time-travel cursor (epoch ms): the graph shows the vault as it was then; null = now. */
  timeCursor: number | null;
  pickerOpen: boolean;
  /** Set by `openPassage`: the page panel opens on the text, at this line. */
  passage: Passage | null;
  region: RegionPlace | null;
  /** A question asked from the search box: the Recall view runs it and clears it. */
  question: string | null;
  /** Whether the map marks the pages of the open threads. */
  threadMarks: boolean;

  setView: (view: ViewId) => void;
  select: (id: string | null) => void;
  setTheme: (theme: ThemePreference) => void;
  updateGraph: (patch: Partial<GraphSettings>) => void;
  setHighlight: (highlight: Highlight | null) => void;
  setTimeCursor: (time: number | null) => void;
  setPickerOpen: (open: boolean) => void;
  /** Open a page in the panel at one line of its file. */
  openPassage: (id: string, line: number) => void;
  /** Go to Recall with a question to run there. */
  askRecall: (question: string) => void;
  openRegion: (hub: string) => void;
  updateRegion: (patch: Partial<RegionPlace>) => void;
  setThreadMarks: (on: boolean) => void;
  /** Close the page and the region it was opened from. */
  closePanel: () => void;
  /** Leave what narrows the graph: the focus, the lit pages or the replay. False when nothing did. */
  widen: () => boolean;
  /** Re-read status and, when the server has a newer model, the model. */
  refresh: () => Promise<void>;
  applyStatus: (status: StatusResponse) => Promise<void>;
}

const THEME_KEY = 'vault-explorer.theme';
const GRAPH_KEY = 'vault-explorer.graph';

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? ({ ...fallback, ...(JSON.parse(raw) as object) } as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or blocked storage: settings just do not persist */
  }
}

export const DEFAULT_GRAPH: GraphSettings = {
  dimension: 'map',
  look: 'classic',
  labels: 'hover',
  colorBy: 'kind',
  emphasis: { field: 'tag', value: null },
  showBodyLinks: true,
  showRelations: true,
  showArchived: true,
  showAsymmetric: false,
  hiddenKinds: ['nav'],
  predicate: null,
  focusDepth: 0,
};

/** What a new session starts from whatever the last one left: the map, coloured by kind, unfiltered. */
const PER_SESSION = {
  dimension: DEFAULT_GRAPH.dimension,
  look: DEFAULT_GRAPH.look,
  colorBy: DEFAULT_GRAPH.colorBy,
  predicate: null,
  focusDepth: 0,
};

/** The saved graph settings; a highlight field that no longer exists falls back to the default one. */
export function readGraph(): GraphSettings {
  const graph = { ...readLocal(GRAPH_KEY, DEFAULT_GRAPH), ...PER_SESSION };
  return EMPHASIS_FIELDS.includes(graph.emphasis?.field) ? graph : { ...graph, emphasis: DEFAULT_GRAPH.emphasis };
}

function readTheme(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

let loadingVersion = -1;

export const useStore = create<AppState>((set, get) => ({
  status: null,
  model: null,
  loadError: null,
  connected: true,
  view: 'graph',
  selected: null,
  theme: readTheme(),
  graph: readGraph(),
  highlight: null,
  timeCursor: null,
  pickerOpen: false,
  passage: null,
  region: null,
  question: null,
  threadMarks: true,

  setView: (view) => set({ view }),
  select: (id) => set({ selected: id, passage: null }),
  openPassage: (id, line) => set({ selected: id, passage: { id, line } }),
  askRecall: (question) => set({ view: 'recall', question }),
  openRegion: (hub) =>
    set({ selected: null, passage: null, region: { hub, tie: null, pair: null, allPairs: false, allPages: false, scroll: 0 } }),
  updateRegion: (patch) => set((s) => (s.region ? { region: { ...s.region, ...patch } } : {})),
  setThreadMarks: (threadMarks) => set({ threadMarks }),
  closePanel: () => set({ selected: null, passage: null, region: null }),
  widen: () => {
    const { graph, highlight, timeCursor, updateGraph } = get();
    if (graph.focusDepth === 0 && highlight === null && timeCursor === null) return false;
    updateGraph({ focusDepth: 0 });
    set({ highlight: null, timeCursor: null });
    return true;
  },
  setTheme: (theme) => {
    try {
      if (theme === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
    set({ theme });
  },
  updateGraph: (patch) => {
    const graph = { ...get().graph, ...patch };
    writeLocal(GRAPH_KEY, { ...graph, ...PER_SESSION, emphasis: { field: graph.emphasis.field, value: null } });
    // Focus, lit pages and replay each choose the pages that count: one at a time.
    set(patch.focusDepth ? { graph, highlight: null, timeCursor: null } : { graph });
  },
  setHighlight: (highlight) => {
    if (highlight && get().graph.focusDepth > 0) get().updateGraph({ focusDepth: 0 });
    set(highlight ? { highlight, timeCursor: null } : { highlight });
  },
  setTimeCursor: (timeCursor) => {
    if (timeCursor !== null && get().graph.focusDepth > 0) get().updateGraph({ focusDepth: 0 });
    set(timeCursor === null ? { timeCursor } : { timeCursor, highlight: null });
  },
  setPickerOpen: (pickerOpen) => set({ pickerOpen }),

  refresh: async () => {
    try {
      await get().applyStatus(await api.status());
    } catch (err) {
      set({ loadError: err instanceof Error ? err.message : String(err) });
    }
  },

  applyStatus: async (status) => {
    const previousVault = get().status?.vault ?? null;
    set({ status });
    // Only a real switch resets: the first status after a reload must keep a ?page= deep link.
    if (previousVault !== null && status.vault !== previousVault) set({ selected: null, highlight: null, timeCursor: null, region: null });
    if (!status.ready) {
      set({ model: null, loadError: status.error });
      return;
    }
    const current = get().model;
    if (current && current.version === status.modelVersion && current.vault.root === status.vault) return;
    if (loadingVersion === status.modelVersion) return;
    loadingVersion = status.modelVersion;
    try {
      const model = await api.model();
      const selected = get().selected;
      set({
        model,
        loadError: status.error,
        selected: selected && model.pages.some((p) => p.id === selected) ? selected : null,
      });
    } catch (err) {
      set({ loadError: err instanceof ApiFailure || err instanceof Error ? err.message : String(err) });
    } finally {
      loadingVersion = -1;
    }
  },
}));

/**
 * Hand over to the graph from another view or the page panel. A recall lens or a time cursor left
 * on would paint over what the patch sets, and a focused neighbourhood would hide most of the pages
 * it points at: all three are reset, unless the patch sets a focus depth of its own. The camera
 * left on some other pages is forgotten.
 */
export function handToGraph(patch: Partial<GraphSettings>): void {
  const { model, updateGraph, setHighlight, setTimeCursor, setView } = useStore.getState();
  if (model) forgetCameras(model.vault.root);
  updateGraph({ focusDepth: 0, ...patch });
  setHighlight(null);
  setTimeCursor(null);
  setView('graph');
}
