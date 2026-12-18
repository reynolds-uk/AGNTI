// Model rules: which models jobs may use, set on the Record machine (read-only here).
import { useCallback, useEffect, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import type { ModelRules as ModelRulesData } from './rules-api.ts';
import { getRules } from './rules-api.ts';
import { rulesLines } from './rules-model.ts';
import { ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useShowSkeleton } from './ui.tsx';

export function ModelRules() {
  const [rules, setRules] = useState<ModelRulesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const skeleton = useShowSkeleton(rules === null && error === null);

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

  return (
    <>
      <SectionHeader title="Model rules" />
      {error !== null ? (
        <ErrorState title="Couldn't load the model rules" reason={error} onRetry={() => void load()} />
      ) : rules === null ? (
        skeleton ? <SkeletonRows rows={2} label="Loading model rules" /> : null
      ) : rules.errors.length > 0 ? (
        <div role="alert" className="flex flex-col gap-1 rounded-card border border-danger bg-danger-bg p-4 text-sm text-danger">
          {rulesLines(rules).map((line, index) => (
            <p key={`${index}:${line}`} className="flex items-center gap-1">
              {index === 0 && <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
              {line}
            </p>
          ))}
        </div>
      ) : (
        <ListGroup label="Model rules">
          {rulesLines(rules).map((line) => (
            <ListRow key={line} title={line} />
          ))}
        </ListGroup>
      )}
    </>
  );
}
