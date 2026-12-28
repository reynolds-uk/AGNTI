// Workers: the research and build profiles set on the Record machine (read-only here).
// Design: workers say in one line what they are for, group research and build workers under headings with true counts, and label the budget and time limit figures.
// Design: worker titles wrap to two lines, and empty and offline states are one quiet row rather than a large card.
import { useCallback, useEffect, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { getWorkers } from './profiles-api.ts';
import type { WorkersReply } from './profiles-api.ts';
import { WORKERS_RETRY_LABEL, workersAnnouncement, workersSurface } from './profiles-model.ts';
import type { WorkersSurfaceState } from './profiles-model.ts';
import { Button, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useOnline } from './ui.tsx';
import { useShownLoading } from './use-shown-loading.ts';

type WorkersLoaded = Extract<WorkersSurfaceState, { kind: 'one' | 'many' }>;

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

export function Workers() {
  const [data, setData] = useState<WorkersReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();
  const loading = data === null;
  const shownLoading = useShownLoading(loading);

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

  const state = workersSurface({ online, loading: loading || shownLoading, error, reply: data });
  const loaded = state.kind === 'one' || state.kind === 'many';
  const count = loaded ? state.count : state.kind === 'empty' ? 0 : undefined;

  return (
    <>
      <SectionHeader title="Workers" count={count} />
      <p className="text-md mb-3 text-text-secondary">Which workers a job can run as, from the workers folder on the Record machine.</p>
      <p role="status" className="sr-only">{workersAnnouncement(state)}</p>
      {state.kind === 'offline' && (
        <ListGroup label="Workers">
          <ListRow title={wrapTitle(state.title)} line={state.body}
            trailing={<Button look="secondary" disabled why={state.why}>
              {WORKERS_RETRY_LABEL}<span className="sr-only">{'. '}{state.why}</span>
            </Button>} />
        </ListGroup>
      )}
      {state.kind === 'loading' && shownLoading && <SkeletonRows rows={2} label={state.label} />}
      {state.kind === 'error' && (
        <ErrorState title={state.title} reason={state.reason} onRetry={() => void load()} />
      )}
      {state.kind === 'empty' && (
        <ListGroup label="Workers">
          <ListRow title={wrapTitle(state.title)} line={state.body} />
        </ListGroup>
      )}
      {loaded && <WorkersBody state={state} />}
    </>
  );
}

function WorkersBody({ state }: { state: WorkersLoaded }) {
  return (
    <div className="flex flex-col gap-6">
      {state.problems.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 rounded-card border border-danger bg-danger-bg p-4 text-md text-danger">
          {state.problems.map((problem, index) => (
            <p key={`${index}:${problem}`} className="flex items-center gap-1">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /><span className="min-w-0 break-words">{problem}</span>
            </p>
          ))}
        </div>
      )}
      {state.research.length > 0 && (
        <section aria-label="Research workers">
          <SectionHeader title="Research workers" count={state.research.length} />
          <ListGroup label="Research workers">
            {state.research.map((row) => (
              <ListRow key={row.key} title={wrapTitle(row.title)} line={row.detail} />
            ))}
          </ListGroup>
        </section>
      )}
      {state.build.length > 0 && (
        <section aria-label="Build workers">
          <SectionHeader title="Build workers" count={state.build.length} />
          <ListGroup label="Build workers">
            {state.build.map((row) => (
              <ListRow key={row.key} title={wrapTitle(row.title)} line={row.detail} />
            ))}
          </ListGroup>
        </section>
      )}
    </div>
  );
}
