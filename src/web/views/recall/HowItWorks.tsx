import { Fold } from '../../components/Fold.tsx';
import { readStrategy } from './reading.ts';
import { CLAUDE_TOP, type RecallRun } from './recallStore.ts';

/** What runs behind the question, and how to read the scores of the run on screen. */
export function HowItWorks({ run }: { run: RecallRun | null }) {
  const response = run?.response;
  const strategy = response ? readStrategy(response.strategy, response.candidates) : null;
  return (
    <Fold title="How retrieval works">
      <div className="recall-how">
        <p>
          Recall runs the vault’s <code>scripts/retrieve.py</code> (from <code>vault-engine</code>), the same script Claude calls, locally
          on this machine, with the question passed over stdin. BM25 shortlists chunks by keyword, then local embedding models re-rank them
          by meaning. Like any Claude query, a run may update the vault’s untracked embedding cache under <code>.vault-meta/</code>; nothing
          under <code>wiki/</code> is written.
        </p>
        <p>
          English questions recall better: the vault is written in English. Claude’s own protocol retrieves the top {CLAUDE_TOP} passages.
        </p>
        <p>
          Under <em>Scores</em>: BM25 is the keyword match between the question and the passage; it shortlists the candidates.{' '}
          {strategy?.scoreMode === 'fused'
            ? 'Rerank z is each model’s cosine standardized within those candidates (0 is an average one) and averaged: it orders the list, relative to this question.'
            : 'Cosine is the similarity in meaning, and orders the list.'}{' '}
          Without a rerank the list stays in BM25 order.
        </p>
        {strategy?.raw && (
          <p>
            The results on screen: <code>{strategy.raw}</code>
            {strategy.crossEncoder && ', with a cross-encoder rescoring the shortlist'}.
          </p>
        )}
      </div>
    </Fold>
  );
}
