// The read-only "Being built" sheet: what the factory is building, from /api/factory.
// Design: the first line says whether the loop is working, what it is running, and how old the status is.
// Design: tasks are grouped by state under headings whose counts match the rows below.
// Design: task titles wrap to two lines instead of being cut at one.
// Design: the empty and offline states are one quiet row rather than a large card with an icon and its own button.
// Design: Reload is quiet in the empty row and disabled with its reason when offline, leaving no second primary action.
// Design: today's counts sit on their own line and say what they measure, so they do not compete with the task groups.
import { useCallback, useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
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

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function StatusSummary({ view }: { view: FactoryView }) {
  return (
    <div className="flex flex-col gap-1">
      {view.fresh.warning ? (
        <p role="status" className="rounded-inner bg-attention-bg px-2 py-1 text-md text-attention">
          {view.headline}
        </p>
      ) : (
        <p className="text-md text-text">{view.headline}</p>
      )}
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
  const view = state.kind === "empty" || state.kind === "one" || state.kind === "many" ? state.view : null;

  return (
    <>
      <p role="status" className="sr-only">{surfaceAnnouncement(state)}</p>
      {state.kind === "loading" && <SkeletonRows rows={3} label={state.label} />}
      {state.kind === "error" && (
        <ErrorState title={state.title} reason={state.reason} onRetry={onRetry} />
      )}
      {state.kind === "offline" && (
        <ListGroup label="Being built">
          <ListRow title={wrapTitle(state.title)} line={state.body}
            trailing={<Button look="secondary" disabled why={state.why}>
              {FACTORY_RELOAD_LABEL}<span className="sr-only">{". "}{state.why}</span>
            </Button>} />
        </ListGroup>
      )}
      {state.kind === "off" && <p className="text-md text-text-secondary">{state.words}</p>}
      {state.kind === "problem" && (
        <div role="alert" className="flex flex-col gap-2 rounded-card border border-danger bg-danger-bg p-4 text-md text-danger">
          <p className="flex items-center gap-1">
            <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span>{state.problem}</span>
          </p>
          <p>{state.check}</p>
        </div>
      )}
      {view !== null && (
        <div className="flex flex-col gap-4 pt-1">
          <StatusSummary view={view} />
          {state.kind === "empty" && (
            <ListGroup label="Being built">
              <ListRow title={wrapTitle(state.title)} line={state.body}
                trailing={<Button look="quiet" onClick={onRetry} waiting={loading}>{FACTORY_RELOAD_LABEL}</Button>} />
            </ListGroup>
          )}
          {view.groups.map((group) => (
            <section key={group.state} className="flex flex-col">
              <SectionHeader title={group.title} count={group.tasks.length} />
              <ListGroup label={group.title}>
                {group.tasks.map((task, index) => (
                  <ListRow key={`${task.id}:${index}`} title={wrapTitle(task.title)} line={task.id}
                    trailing={<StatusPill status={TASK_PILL[group.state]} />} />
                ))}
              </ListGroup>
            </section>
          ))}
        </div>
      )}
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
