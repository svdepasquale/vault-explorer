// How each view of the graph was left, by vault, for this session: another tab, or a look at the
// same pages in 2D, does not cost the reader their place.

const left = new Map<string, unknown>();
const keyOf = (view: '2d' | 'map', root: string): string => `${view} ${root}`;

/** What `keepCamera` was last given for this view of this vault. */
export const cameraOf = <T>(view: '2d' | 'map', root: string): T | null => (left.get(keyOf(view, root)) as T | undefined) ?? null;
export const keepCamera = (view: '2d' | 'map', root: string, camera: unknown): void => void left.set(keyOf(view, root), camera);
/** Someone sends the reader to other pages of this vault: its graph opens on those. */
export function forgetCameras(root: string): void {
  left.delete(keyOf('2d', root));
  left.delete(keyOf('map', root));
}
