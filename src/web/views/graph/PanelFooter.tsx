import { useDerived } from '../../app/derived.ts';
import { plural } from '../../app/format.ts';
import { useMap } from './map-memory.ts';

/** How many pages the open one is joined to, and how many of them the map can show. */
export default function PanelFooter({ id }: { id: string }) {
  const derived = useDerived();
  return derived && <Counts id={id} derived={derived} />;
}

function Counts({ id, derived }: { id: string; derived: NonNullable<ReturnType<typeof useDerived>> }) {
  const { map } = useMap(derived);
  const neighbors = [...(derived.neighbors.get(id) ?? [])];
  const there = neighbors.filter((other) => map.cells.has(other)).length;
  return (
    <div className="panel-footer">
      {plural(neighbors.length, 'neighbour')} · {map.cells.has(id) ? `${there} on the map` : 'this page is not on the map'}
    </div>
  );
}
