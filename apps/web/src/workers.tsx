import { useCallback, useEffect, useState } from 'react';
import { getWorkers } from './profiles-api.ts';
import { workerRows } from './profiles-model.ts';
import { ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows } from './ui.tsx';

type WorkersData = Awaited<ReturnType<typeof getWorkers>> & { set?: boolean };

export function Workers() {
  const [data, setData] = useState<WorkersData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
    try {
      setData(await getWorkers());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The workers could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error !== null) {
    return <ErrorState title="Workers did not load" reason={error} onRetry={() => void load()} />;
  }

  return (
    <>
      <SectionHeader title="Workers" />
      {data === null ? (
        <SkeletonRows />
      ) : data.set === false ? (
        <p>No workers set up.</p>
      ) : (
        <WorkersBody data={data} />
      )}
    </>
  );
}

function WorkersBody({ data }: { data: WorkersData }) {
  const rows = workerRows(data);

  return (
    <>
      <SectionHeader title="Research" count={rows.research.length} />
      <ListGroup>
        {rows.research.map((row) => (
          <ListRow key={row.key} title={row.title} line={row.line} />
        ))}
      </ListGroup>
      <SectionHeader title="Build" count={rows.build.length} />
      <ListGroup>
        {rows.build.map((row) => (
          <ListRow key={row.key} title={row.title} line={row.line} />
        ))}
      </ListGroup>
      {rows.problems.map((problem, index) => (
        <p key={`${index}:${problem}`}>{problem}</p>
      ))}
    </>
  );
}
