import type { Page, Relation } from '../../../shared/model.ts';
import type { Derived } from '../../app/derived.ts';
import { relationFrom } from '../../app/relation-rows.ts';
import type { GraphSettings } from '../../app/store.ts';
import type { VaultGraph } from './build.ts';
import type { Region } from './regions.ts';
import { edgeVisibility } from './style.ts';

// What the panel says about a region: how many links hold it together, which pages tie it to the
// others, and what its pages have in common.

export interface PagePair {
  /** The page of this region first, then the one across. */
  ends: [string, string];
  relations: Relation[];
  /** Times either page links to the other in its text. */
  mentions: number;
  /** Epoch ms of the first known link. */
  since: number | null;
}

export interface RegionTie {
  region: number;
  strength: number;
  pairs: PagePair[];
  /** All the pairs, whatever the filters leave. */
  total: number;
}

export interface RegionLinks {
  inside: number;
  insideTotal: number;
  ties: RegionTie[];
}

/**
 * The links of a region between the pages shown, under the filters on and at the cursor of a
 * replay: the counts change with them, the totals and its shape do not.
 */
export function regionLinks(
  region: Region,
  graph: VaultGraph,
  regionOf: (id: string) => number | undefined,
  settings: GraphSettings,
  shown: ReadonlySet<string>,
  time: number | null,
): RegionLinks {
  let inside = 0;
  let insideTotal = 0;
  const pairs = new Map<number, PagePair[]>();
  const totals = new Map<number, number>();
  for (const id of region.pages)
    graph.forEachEdge(id, (_key, attrs, source, target) => {
      const other = source === id ? target : source;
      const across = regionOf(other);
      if (across === undefined) return;
      const { typed, body } = shown.has(id) && shown.has(other) ? edgeVisibility(attrs, settings, time) : { typed: false, body: false };
      if (across === region.id) {
        // Seen from both of its pages: counted from one.
        if (id > other) return;
        insideTotal++;
        if (typed || body) inside++;
        return;
      }
      totals.set(across, (totals.get(across) ?? 0) + 1);
      if (!typed && !body) return;
      const relations = typed ? attrs.relations.filter((r) => !settings.predicate || r.predicate === settings.predicate) : [];
      const pair: PagePair = { ends: [id, other], relations, mentions: body ? attrs.body : 0, since: attrs.since };
      pairs.set(across, [...(pairs.get(across) ?? []), pair]);
    });
  const ties = region.ties.map((t) => ({
    region: t.region,
    strength: t.strength,
    pairs: (pairs.get(t.region) ?? []).sort(
      (a, b) =>
        Number(b.relations.length > 0) - Number(a.relations.length > 0) ||
        b.mentions - a.mentions ||
        a.ends.join().localeCompare(b.ends.join()),
    ),
    total: totals.get(t.region) ?? 0,
  }));
  return { inside, insideTotal, ties };
}

/** How a pair is related, read from its first page. */
export const pairWording = ({ ends, relations }: PagePair): string => relations.map((r) => relationFrom(ends[0], r)).join(' · ');

/** Below this, a tag says little about a region: few of its pages have it, or many pages elsewhere do. */
const TELLING = 0.2;

/** Up to three tags that most of a region has and little else on the map does. */
export function tellingTags(region: Region, onMap: Iterable<string>, derived: Derived): string[] {
  const tagsOf = (id: string): Page['tags'] => [...new Set(derived.pageById.get(id)?.tags ?? [])];
  const everywhere = new Map<string, number>();
  for (const id of onMap) for (const tag of tagsOf(id)) everywhere.set(tag, (everywhere.get(tag) ?? 0) + 1);
  const here = new Map<string, number>();
  for (const id of region.pages) for (const tag of tagsOf(id)) here.set(tag, (here.get(tag) ?? 0) + 1);
  return [...here]
    .filter(([tag, n]) => n >= 3 && tag !== region.name)
    .map(([tag, n]) => ({ tag, score: (n / region.pages.length) * (n / (everywhere.get(tag) ?? n)) }))
    .filter(({ score }) => score >= TELLING)
    .sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag))
    .slice(0, 3)
    .map(({ tag }) => tag);
}
