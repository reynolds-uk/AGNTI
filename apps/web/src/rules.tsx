// Model rules: which models jobs may use, set on the Record machine (read-only here).
// Design: model rules say in one line what they are for, list rules under a heading with their true count, and keep the fallback sentence as a quiet line instead of another look-alike row.
// Design: rule lines wrap to two lines, and empty and offline states are one quiet row rather than a large card.
import { useCallback, useEffect, useState } from 'react';
import type { ModelRules as ModelRulesData } from './rules-api.ts';
import { getRules } from './rules-api.ts';
import { RULES_RETRY_LABEL, rulesAnnouncement, rulesSurface } from './rules-model.ts';
import { Button, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useOnline } from './ui.tsx';
import { useShownLoading } from './use-shown-loading.ts';

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function wrapLine(text: string) {
  return <span className="break-words">{text}</span>;
}

export function ModelRules() {
  const [rules, setRules] = useState<ModelRulesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();
  const loading = rules === null;
  const shownLoading = useShownLoading(loading);

  const load = useCallback(async () => {
    setRules(null);
    setError(null);
    try {
      setRules(await getRules());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The model rules could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const state = rulesSurface({ online, loading: loading || shownLoading, error, rules });
  const loaded = state.kind === 'one' || state.kind === 'many';
  const count = loaded ? state.rules.length : state.kind === 'empty' ? 0 : undefined;

  return (
    <>
      <SectionHeader title="Model rules" count={count} />
      <p className="mb-3 break-words text-md text-text-secondary">Which model each job uses, from the rules file on the Record machine.</p>
      <p role="status" className="sr-only">{rulesAnnouncement(state)}</p>
      {state.kind === 'offline' && (
        <ListGroup label="Model rules">
          <ListRow title={wrapTitle(state.title)} line={wrapLine(state.body)}
            trailing={<Button look="secondary" disabled why={state.why}>
              {RULES_RETRY_LABEL}<span className="sr-only">{'. '}{state.why}</span>
            </Button>} />
        </ListGroup>
      )}
      {state.kind === 'loading' && shownLoading && <SkeletonRows rows={2} label={state.label} />}
      {state.kind === 'error' && (
        <ErrorState title={state.title} reason={state.reason} onRetry={() => void load()} />
      )}
      {state.kind === 'empty' && (
        <ListGroup label="Model rules">
          <ListRow title={wrapTitle(state.title)} line={wrapLine(state.body)} />
        </ListGroup>
      )}
      {loaded && (
        <>
          {state.rules.length > 0 && (
            <ListGroup label="Model rules">
              {state.rules.map((line, index) => (
                <ListRow key={`${index}:${line}`} title={wrapTitle(line)} />
              ))}
            </ListGroup>
          )}
          <p className={state.rules.length > 0 ? 'mt-3 break-words text-md text-text-secondary' : 'break-words text-md text-text-secondary'}>
            {state.otherwise}
          </p>
        </>
      )}
    </>
  );
}
