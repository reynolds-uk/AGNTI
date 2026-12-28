// The read-only "Being built" sheet: what the factory is building, from /api/factory.
import { useCallback, useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import { getFactory } from "./factory-api.ts";
import { factoryDisplay } from "./factory-model.ts";
import type { FactoryReply, FactoryTaskState } from "./factory-model.ts";
import { Sheet } from "./overlays.tsx";
import {
  ErrorState,
  ListGroup,
  ListRow,
  SectionHeader,
  SkeletonRows,
  StatusPill,
  useShowSkeleton,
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

function BeingBuiltBody({ reply, loading, error, onRetry }: {
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const skeleton = useShowSkeleton(reply === null && error === null && loading);
  if (error !== null) {
    return <ErrorState title="Couldn't load what's being built" reason={error} onRetry={onRetry} />;
  }
  if (reply === null) {
    return skeleton ? <SkeletonRows rows={3} label="Loading what's being built" /> : null;
  }
  const display = factoryDisplay(reply, new Date());
  if (display.kind === "off") {
    return <p className="text-md text-text-secondary">The factory is off.</p>;
  }
  if (display.kind === "problem") {
    return (
      <div role="alert" className="flex flex-col gap-2 rounded-card border border-danger bg-danger-bg p-4 text-sm text-danger">
        <p className="flex items-center gap-1">
          <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          <span>{display.problem}</span>
        </p>
        <p>{display.check}</p>
      </div>
    );
  }
  const view = display.view;
  return (
    <div className="flex flex-col gap-4 pt-1">
      <div className="flex flex-col gap-1">
        {view.fresh.warning ? (
          <p role="status" className="rounded-inner bg-attention-bg px-2 py-1 text-sm text-attention">
            {view.fresh.words}
          </p>
        ) : (
          <p className="text-sm text-text-secondary">{view.fresh.words}</p>
        )}
        <p className="text-md text-text">{view.loopWords}</p>
        <p className="text-sm text-text-secondary">{view.today.words}</p>
      </div>
      {view.groups.length === 0 ? (
        <p className="text-sm text-text-secondary">No tasks yet.</p>
      ) : (
        view.groups.map((group) => (
          <section key={group.state} className="flex flex-col">
            <SectionHeader title={group.title} count={group.tasks.length} />
            <ListGroup label={group.title}>
              {group.tasks.map((task, index) => (
                <ListRow key={`${task.id}:${index}`} title={task.title} line={task.id}
                  trailing={<StatusPill status={TASK_PILL[group.state]} />} />
              ))}
            </ListGroup>
          </section>
        ))
      )}
    </div>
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
  return (
    <Sheet open={open} title="Being built" onClose={onClose}>
      {open && <BeingBuiltBody reply={reply} loading={loading} error={error} onRetry={onRetry} />}
    </Sheet>
  );
}
