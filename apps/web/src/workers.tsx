// Workers: the research and build profiles set on the Record machine (read-only here).
import { useCallback, useEffect, useState } from 'react';
import { CircleAlert, CloudOff, Users } from 'lucide-react';
import { getWorkers } from './profiles-api.ts';
import type { WorkersReply } from './profiles-api.ts';
import { WORKERS_RETRY_LABEL, workersAnnouncement, workersSurface } from './profiles-model.ts';
import type { WorkersSurfaceState } from './profiles-model.ts';
import { Button, Empty, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useOnline } from './ui.tsx';

type WorkersLoaded = Extract<WorkersSurfaceState, { kind: 'one' | 'many' }>;

export function Workers() {
  const [data, setData] = useState<WorkersReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();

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

  const state = workersSurface({ online, loading: data === null, error, reply: data });

  return (
    <>
      <SectionHeader title="Workers" />
      <p role="status" className="sr-only">{workersAnnouncement(state)}</p>
      {state.kind === 'offline' && (
        <Empty icon={CloudOff} title={state.title}
          action={<Button look="secondary" disabled why={state.why}>
            {WORKERS_RETRY_LABEL}<span className="sr-only">{'. '}{state.why}</span>
          </Button>}>
          {state.body}
        </Empty>
      )}
      {state.kind === 'loading' && <SkeletonRows rows={2} label={state.label} />}
      {state.kind === 'error' && (
        <ErrorState title={state.title} reason={state.reason} onRetry={() => void load()} />
      )}
      {state.kind === 'empty' && (
        <Empty icon={Users} title={state.title}>{state.body}</Empty>
      )}
      {(state.kind === 'one' || state.kind === 'many') && <WorkersBody state={state} />}
    </>
  );
}

function WorkersBody({ state }: { state: WorkersLoaded }) {
  return (
    <div className="flex flex-col gap-3">
      {state.problems.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 rounded-card border border-danger bg-danger-bg p-4 text-md text-danger">
          {state.problems.map((problem, index) => (
            <p key={`${index}:${problem}`} className="flex items-center gap-1">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{problem}
            </p>
          ))}
        </div>
      )}
      {state.research.length > 0 && (
        <ListGroup label="Research workers">
          {state.research.map((row) => (
            <ListRow key={row.key} title={row.title} line={`Research · ${row.line}`} />
          ))}
        </ListGroup>
      )}
      {state.build.length > 0 && (
        <ListGroup label="Build workers">
          {state.build.map((row) => (
            <ListRow key={row.key} title={row.title} line={`Build · ${row.line}`} />
          ))}
        </ListGroup>
      )}
    </div>
  );
}
