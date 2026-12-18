// Workers: the research and build profiles set on the Record machine (read-only here).
import { useCallback, useEffect, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { getWorkers } from './profiles-api.ts';
import type { WorkersReply } from './profiles-api.ts';
import { workerRows } from './profiles-model.ts';
import { ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useShowSkeleton } from './ui.tsx';

export function Workers() {
  const [data, setData] = useState<WorkersReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const skeleton = useShowSkeleton(data === null && error === null);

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

  return (
    <>
      <SectionHeader title="Workers" />
      {error !== null ? (
        <ErrorState title="Couldn't load the workers" reason={error} onRetry={() => void load()} />
      ) : data === null ? (
        skeleton ? <SkeletonRows rows={2} label="Loading workers" /> : null
      ) : (
        <WorkersBody data={data} />
      )}
    </>
  );
}

function WorkersBody({ data }: { data: WorkersReply }) {
  const rows = workerRows(data);
  const none = rows.research.length === 0 && rows.build.length === 0;

  return (
    <div className="flex flex-col gap-3">
      {rows.problems.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 rounded-card border border-danger bg-danger-bg p-4 text-sm text-danger">
          {rows.problems.map((problem, index) => (
            <p key={`${index}:${problem}`} className="flex items-center gap-1">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{problem}
            </p>
          ))}
        </div>
      )}
      {none && rows.problems.length === 0 && (
        <p className="text-sm text-text-secondary">No workers set up.</p>
      )}
      {rows.research.length > 0 && (
        <ListGroup label="Research workers">
          {rows.research.map((row) => (
            <ListRow key={row.key} title={row.title} line={`Research · ${row.line}`} />
          ))}
        </ListGroup>
      )}
      {rows.build.length > 0 && (
        <ListGroup label="Build workers">
          {rows.build.map((row) => (
            <ListRow key={row.key} title={row.title} line={`Build · ${row.line}`} />
          ))}
        </ListGroup>
      )}
    </div>
  );
}
