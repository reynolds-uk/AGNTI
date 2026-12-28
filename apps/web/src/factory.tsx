// The read-only "Being built" sheet: what the factory is building, from /api/factory.
import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CloudOff, ListChecks } from "lucide-react";
import { getFactory } from "./factory-api.ts";
import {
  FACTORY_RELOAD_LABEL,
  factorySurface,
  surfaceAnnouncement,
} from "./factory-model.ts";
import type { FactoryReply, FactoryTaskState, FactoryView } from "./factory-model.ts";
import { Sheet } from "./overlays.tsx";
import {
  Button,
  Empty,
  ErrorState,
  ListGroup,
  ListRow,
  SectionHeader,
  SkeletonRows,
  StatusPill,
  useOnline,
} from "./ui.tsx";
import type { Status } from "./ui.tsx";

export interface FactoryLoad {
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

export function useFactory(active: boolean): FactoryLoad {
  const [reply, setReply] = useState<FactoryReply | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    setReply(null);
    try {
      setReply(await getFactory());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The factory status could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  return { reply, loading, error, reload };
}

const TASK_PILL: Record<FactoryTaskState, Status> = {
  running: "running",
  waiting: "queued",
  failed: "failed",
  held: "stopped",
  passed: "passed",
};

function StatusSummary({ view }: { view: FactoryView }) {
  return (
    <div className="flex flex-col gap-1">
      {view.fresh.warning ? (
        <p role="status" className="rounded-inner bg-attention-bg px-2 py-1 text-md text-attention">
          {view.fresh.words}
        </p>
      ) : (
        <p className="text-md text-text-secondary">{view.fresh.words}</p>
      )}
      <p className="text-md text-text">{view.loopWords}</p>
      <p className="text-md text-text-secondary">{view.today.words}</p>
    </div>
  );
}

function BeingBuiltBody({ reply, loading, error, online, now, onRetry }: {
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  online: boolean;
  now: Date;
  onRetry: () => void;
}) {
  const state = factorySurface({ online, loading, error, reply, now });
  const live = <p role="status" className="sr-only">{surfaceAnnouncement(state)}</p>;

  if (state.kind === "loading") {
    return <>{live}<SkeletonRows rows={3} label={state.label} /></>;
  }
  if (state.kind === "error") {
    return <>{live}<ErrorState title={state.title} reason={state.reason} onRetry={onRetry} /></>;
  }
  if (state.kind === "offline") {
    return (
      <>
        {live}
        <Empty icon={CloudOff} title={state.title}
          action={<Button look="secondary" disabled why={state.why}>{FACTORY_RELOAD_LABEL}</Button>}>
          {state.body}
        </Empty>
      </>
    );
  }
  if (state.kind === "off") {
    return <>{live}<p className="text-md text-text-secondary">{state.words}</p></>;
  }
  if (state.kind === "problem") {
    return (
      <>
        {live}
        <div role="alert" className="flex flex-col gap-2 rounded-card border border-danger bg-danger-bg p-4 text-md text-danger">
          <p className="flex items-center gap-1">
            <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span>{state.problem}</span>
          </p>
          <p>{state.check}</p>
        </div>
      </>
    );
  }
  if (state.kind === "empty") {
    return (
      <>
        {live}
        <div className="flex flex-col gap-4 pt-1">
          <StatusSummary view={state.view} />
          <Empty icon={ListChecks} title={state.title}
            action={<Button look="secondary" onClick={onRetry} waiting={loading}>{FACTORY_RELOAD_LABEL}</Button>}>
            {state.body}
          </Empty>
        </div>
      </>
    );
  }
  const view = state.view;
  return (
    <>
      {live}
      <div className="flex flex-col gap-4 pt-1">
        <StatusSummary view={view} />
        {view.groups.map((group) => (
          <section key={group.state} className="flex flex-col">
            <SectionHeader title={group.title} count={group.tasks.length} />
            <ListGroup label={group.title}>
              {group.tasks.map((task, index) => (
                <ListRow key={`${task.id}:${index}`} title={task.title} line={task.id}
                  trailing={<StatusPill status={TASK_PILL[group.state]} />} />
              ))}
            </ListGroup>
          </section>
        ))}
      </div>
    </>
  );
}

export function BeingBuiltSheet({ open, reply, loading, error, onClose, onRetry }: {
  open: boolean;
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
}) {
  const online = useOnline();
  return (
    <Sheet open={open} title="Being built" onClose={onClose}>
      {open && (
        <BeingBuiltBody reply={reply} loading={loading} error={error} online={online}
          now={new Date()} onRetry={onRetry} />
      )}
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
