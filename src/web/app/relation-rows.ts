import { isOneSided, PREDICATES, type Page, type Relation } from '../../shared/model.ts';

const PREDICATE = new Map(PREDICATES.map((p) => [p.name, p]));

export interface RelationRow {
  label: string;
  other: string;
  oneSided: string | null;
}

/** A relation read from one of its two pages: `→ depends on`, `← hosts`. */
export function relationFrom(page: string, r: Relation): string {
  const def = PREDICATE.get(r.predicate);
  return r.from === page ? `→ ${def?.label ?? r.predicate}` : `← ${def?.inverseLabel ?? def?.label ?? r.predicate}`;
}

/**
 * Typed relations read from this page's side, grouped by label. A partner shows up
 * once per label: a predicate with no inverse stays two Relation objects when both
 * pages declare it, one in each direction.
 */
export function relationRows(page: Page, relations: Relation[]): [string, RelationRow[]][] {
  const groups = new Map<string, RelationRow[]>();
  for (const r of relations) {
    const def = PREDICATE.get(r.predicate);
    const outgoing = r.from === page.id;
    const label = outgoing ? (def?.label ?? r.predicate) : (def?.inverseLabel ?? `← ${r.predicate}`);
    let oneSided: string | null = null;
    if (isOneSided(r)) {
      oneSided = r.declaredOnFrom ? `declared only on ${r.from}` : `declared only on ${r.to}`;
    }
    const row = { label, other: outgoing ? r.to : r.from, oneSided };
    const list = groups.get(label);
    if (!list) {
      groups.set(label, [row]);
      continue;
    }
    const dup = list.find((x) => x.other === row.other);
    if (dup) dup.oneSided ??= row.oneSided;
    else list.push(row);
  }
  return [...groups].sort((a, b) => a[0].localeCompare(b[0]));
}
