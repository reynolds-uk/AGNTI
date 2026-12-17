import { useCallback, useEffect, useState } from 'react';
import type { ModelRules as ModelRulesData } from './rules-api.ts';
import { getRules } from './rules-api.ts';
import { rulesLines } from './rules-model.ts';
import { ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows } from './ui.tsx';

export function ModelRules() {
  const [rules, setRules] = useState<ModelRulesData | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (error !== null) {
    return <ErrorState title="Model rules" reason={error} onRetry={() => void load()} />;
  }

  return (
    <>
      <SectionHeader title="Model rules" />
      {rules === null ? (
        <SkeletonRows />
      ) : (
        <ListGroup>
          {rulesLines(rules).map((line) => (
            <ListRow key={line} title={line} />
          ))}
        </ListGroup>
      )}
    </>
  );
}
