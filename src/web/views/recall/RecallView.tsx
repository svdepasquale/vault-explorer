import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../../app/store.ts';
import { HowItWorks } from './HowItWorks.tsx';
import { QueryBar } from './QueryBar.tsx';
import { errorCopy } from './reading.ts';
import { RecallResults } from './RecallResults.tsx';
import { useRecall, type RecallRun } from './recallStore.ts';
import './recall.css';

const NOT_RETRYABLE = new Set(['unsupported', 'bad-request', 'no-vault']);

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function RunningLine({ run }: { run: RecallRun }) {
  const seconds = Math.max(0, (useNow(100) - run.startedAt) / 1000);
  return (
    <div className="recall-running">
      <span className="recall-spinner" aria-hidden="true" />
      <span role="status">Running retrieve.py for “{run.query}”</span>
      <span className="recall-running-time" aria-hidden="true">
        {seconds.toFixed(1)} s
      </span>
      {seconds > 2.5 && (
        <span className="recall-running-hint">The first query after vault edits embeds the new chunks, which can take a few seconds.</span>
      )}
    </div>
  );
}

function ErrorBox({ run, onRetry }: { run: RecallRun; onRetry: () => void }) {
  const [copied, setCopied] = useState(false);
  const failure = run.error;
  if (!failure) return null;
  const copy = errorCopy(failure.code, run.vault);
  const command = copy.command;
  const copyCommand = (): void => {
    if (!command) return;
    try {
      void navigator.clipboard?.writeText(command).then(
        () => setCopied(true),
        () => setCopied(false),
      );
    } catch {
      /* clipboard unavailable: the command stays selectable */
    }
  };
  return (
    <div className="recall-error" role="alert">
      <span className="recall-error-icon" aria-hidden="true">
        !
      </span>
      <div className="recall-error-body">
        <p className="recall-error-title">{copy.title}</p>
        <p className="recall-error-hint">{copy.hint}</p>
        {command && (
          <div className="recall-cmd">
            <code>{command}</code>
            <button type="button" className="btn btn-small" onClick={copyCommand}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
        <p className="recall-error-detail">
          {failure.message} <span className="recall-error-code">({failure.code})</span>
        </p>
        {!NOT_RETRYABLE.has(failure.code) && (
          <div>
            <button type="button" className="btn btn-small" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Recall: run the vault's own retrieval for a question and show what comes back. */
export default function RecallView() {
  const model = useStore((s) => s.model);
  const current = useRecall((s) => s.current);
  const lastDone = useRecall((s) => s.lastDone);
  const question = useStore((s) => s.question);
  const root = model?.vault.root;
  // Asked from the search box of the top bar.
  useEffect(() => {
    // Asked once: StrictMode runs this twice for the same render.
    if (question === null || root === undefined || useStore.getState().question === null) return;
    useStore.setState({ question: null });
    const { setDraft, run, top } = useRecall.getState();
    setDraft(question);
    void run(root, question, top);
  }, [question, root]);
  if (!model) return null;

  const vault = model.vault.root;
  const enabled = model.vault.capabilities.recall;
  const run = current?.vault === vault ? current : null;
  const previous = lastDone?.vault === vault && lastDone !== run ? lastDone : null;

  let body: ReactNode;
  if (!run) {
    body = null;
  } else if (run.status === 'running') {
    body = (
      <>
        <RunningLine run={run} />
        {previous && <RecallResults run={previous} stale />}
      </>
    );
  } else if (run.status === 'error') {
    body = <ErrorBox run={run} onRetry={() => void useRecall.getState().run(vault, run.query, run.top)} />;
  } else {
    body = <RecallResults run={run} stale={false} />;
  }

  return (
    <div className="view-scroll">
      <div className="view-page recall-page">
        <header className="view-head">
          <h1 className="view-title">Recall</h1>
          <p className="section-note">Search the vault’s retrieval index</p>
        </header>

        {!enabled && (
          <div className="recall-callout" role="note">
            <span className="recall-callout-icon" aria-hidden="true">
              i
            </span>
            <div>
              <p className="recall-callout-title">Recall is not available for this vault</p>
              <p>
                It runs <code>scripts/retrieve.py</code> from a <code>vault-engine</code> checkout next to the vault (or{' '}
                <code>VAULT_ENGINE</code>, or the vault’s own <code>scripts/</code>), and none was found, so there is nothing to run. The
                other views work as usual.
              </p>
            </div>
          </div>
        )}

        <QueryBar vault={vault} enabled={enabled} />
        {enabled && body}
        <HowItWorks run={run} />
      </div>
    </div>
  );
}
