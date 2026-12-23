import { useEffect, useState } from 'react';
import type { RecallUsage } from '../../shared/model.ts';
import { api } from './api.ts';
import { useStore } from './store.ts';

/**
 * What the automatic recall pointed to on this machine. Asked for by the views that show it, once
 * per model: the log grows with every prompt, so it is no part of the model. Null until it is
 * read, and in a vault without a log.
 */
export function useRecallUsage(): RecallUsage | null {
  const version = useStore((s) => s.model?.version ?? null);
  const [usage, setUsage] = useState<RecallUsage | null>(null);
  useEffect(() => {
    if (version === null) return;
    let alive = true;
    api.recallUsage().then(
      (read) => alive && setUsage(read),
      () => alive && setUsage(null),
    );
    return () => {
      alive = false;
    };
  }, [version]);
  return usage;
}
