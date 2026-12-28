// Model rules: which models jobs may use, set on the Record machine (read-only here).
import { useCallback, useEffect, useState } from 'react';
import { CloudOff, ListChecks } from 'lucide-react';
import type { ModelRules as ModelRulesData } from './rules-api.ts';
import { getRules } from './rules-api.ts';
import { RULES_RETRY_LABEL, rulesAnnouncement, rulesSurface } from './rules-model.ts';
import { Button, Empty, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useOnline } from './ui.tsx';

export function ModelRules() {
  const [rules, setRules] = useState<ModelRulesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();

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

  const state = rulesSurface({ online, loading: rules === null, error, rules });

  return (
    <>
      <SectionHeader title="Model rules" />
      <p role="status" className="sr-only">{rulesAnnouncement(state)}</p>
      {state.kind === 'offline' && (
        <Empty icon={CloudOff} title={state.title}
          action={<Button look="secondary" disabled why={state.why}>
            {RULES_RETRY_LABEL}<span className="sr-only">{'. '}{state.why}</span>
          </Button>}>
          {state.body}
        </Empty>
      )}
      {state.kind === 'loading' && <SkeletonRows rows={2} label={state.label} />}
      {state.kind === 'error' && (
        <ErrorState title={state.title} reason={state.reason} onRetry={() => void load()} />
      )}
      {state.kind === 'empty' && (
        <Empty icon={ListChecks} title={state.title}>{state.body}</Empty>
      )}
      {(state.kind === 'one' || state.kind === 'many') && (
        <ListGroup label="Model rules">
          {state.lines.map((line, index) => (
            <ListRow key={`${index}:${line}`} title={line} />
          ))}
        </ListGroup>
      )}
    </>
  );
}
