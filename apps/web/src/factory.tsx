// The Factory sheet: how the loop is doing, what is running, waiting, recent and held,
// and the place to queue a task for the factory inbox.
// Design: the first line says how the loop is doing and how old the news is.
// Design: each group is named with its true count, capped at eight with Show all.
// Design: recent results are newest first, and a failure shows its one plain reason.
// Design: one primary action, New task, opens the sheet; everything else stays quiet.
// Design: a missing part is left out and one quiet line at the foot says so, never an error.
// Design: a sent task appears under Waiting as sent, not yet collected, with Hold.
import { useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import { getFactories, getFactory, getFactoryMarks, getFactoryTasks, holdFactoryTask, releaseFactoryTask, setActiveFactory } from "./factory-api.ts";
import { FactoryPicker } from "./factory-picker.tsx";
import { factoriesView, rememberChosenFactory } from "./factories-model.ts";
import type { FactoriesReply, FactoriesView } from "./factories-model.ts";
import { FactoryNeeds } from "./factory-needs.tsx";
import { FactoryWaiting } from "./factory-waiting.tsx";
import type { FactoryWaitingMark } from "./factory-waiting-model.ts";
import { ChangeOpenSheet } from "./change-open.tsx";
import {
  FACTORY_RELOAD_LABEL,
  GROUP_LIMIT,
  MISSING_DETAILS_WORDS,
  NOT_AVAILABLE_YET,
  factoryParts,
  factorySurface,
  sentHeldTasks,
  sentWaitingTasks,
  surfaceAnnouncement,
  visibleRows,
} from "./factory-model.ts";
import type {
  FactoryInboxReply,
  FactoryInboxTask,
  FactoryPart,
  FactoryReply,
  FactoryView,
} from "./factory-model.ts";
import { useLive } from "./live.ts";
import { useShownLoading } from "./use-shown-loading.ts";
import { Sheet } from "./overlays.tsx";
import { NewTaskSheet } from "./factory-task.tsx";
import { INBOX_UNSET_WORDS, NEW_TASK_LABEL, SENT_TO_INBOX_WORDS } from "./factory-task-model.ts";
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

export interface FactoryLoad {
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

/** Reads the factory status now and again by itself while the sheet is open. */
export function useFactory(active: boolean, factory: string | null = null): FactoryLoad {
  const online = useOnline();
  const live = useLive<FactoryReply>({
    read: () => getFactory(undefined, factory),
    active,
    online,
    errorFallback: "The factory status could not be loaded.",
  });
  return { reply: live.data, loading: live.loading, error: live.error, reload: live.reload };
}

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function wrapLine(text: string | undefined) {
  if (!text) return undefined;
  return <span className="break-words">{text}</span>;
}

function StatusSummary({ view }: { view: FactoryView }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-md text-text">{view.doing}</p>
      {view.fresh.warning ? (
        <p role="status" className="rounded-inner bg-attention-bg px-2 py-1 text-md text-attention">
          {view.fresh.words}
        </p>
      ) : (
        <p className="text-sm text-text-secondary">{view.fresh.words}</p>
      )}
      <p className="text-sm text-text-secondary">{view.today.words}</p>
    </div>
  );
}

function ShowAll({ onShow }: { onShow: () => void }) {
  return (
    <div className="mt-2 flex justify-center">
      <Button look="quiet" onClick={onShow}>Show all</Button>
    </div>
  );
}

function BeingBuiltBody({ reply, marks, loading, error, online, now, onRetry, inboxTasks, inboxUnset, inboxUnavailable, notice, actionError, busyName, onHold, onRelease, onOpenChange, focusTask, onFocused }: {
  reply: FactoryReply | null;
  marks: readonly FactoryWaitingMark[] | null;
  loading: boolean;
  error: string | null;
  online: boolean;
  now: Date;
  onRetry: () => void;
  inboxTasks: readonly FactoryInboxTask[];
  inboxUnset: boolean;
  inboxUnavailable: boolean;
  notice: string | null;
  actionError: string | null;
  busyName: string | null;
  onHold: (name: string) => void;
  onRelease: (name: string) => void;
  onOpenChange: (task: string) => void;
  focusTask: string | null;
  onFocused: () => void;
}) {
  const shownLoading = useShownLoading(loading);
  const state = factorySurface({ online, loading: loading || shownLoading, error, reply, now });
  const view = state.kind === "empty" || state.kind === "one" || state.kind === "many" ? state.view : null;
  const status = reply !== null && reply.on && "status" in reply ? reply.status : null;
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const show = (key: string) => setShown((prev) => ({ ...prev, [key]: true }));

  const sentWaiting = status === null
    ? inboxTasks.filter((task) => !task.held)
    : sentWaitingTasks(status, inboxTasks);
  const sentHeld = status === null
    ? inboxTasks.filter((task) => task.held)
    : sentHeldTasks(status, inboxTasks);
  const parts = view === null
    ? { parts: [] as FactoryPart[], missing: false }
    : factoryParts(view, sentWaiting.length, sentHeld.length);
  const hasPart = (kind: FactoryPart) => parts.parts.includes(kind);

  return (
    <>
      <FactoryNeeds reply={reply} />
      <p role="status" className="sr-only">{surfaceAnnouncement(state)}</p>
      {state.kind === "loading" && shownLoading && <SkeletonRows rows={3} label={state.label} />}
      {state.kind === "error" && (
        <ErrorState title={state.title} reason={state.reason} onRetry={onRetry} />
      )}
      {state.kind === "offline" && (
        <ListGroup label="Being built">
          <ListRow title={wrapTitle(state.title)} line={wrapLine(state.body)}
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
            <span className="min-w-0 break-words">{state.problem}</span>
          </p>
          <p className="break-words">{state.check}</p>
        </div>
      )}
      {notice !== null && (
        <p role="status" className="mt-3 rounded-inner bg-ok-bg px-2 py-1 text-md text-ok break-words">{notice}</p>
      )}
      {actionError !== null && (
        <p role="alert" className="mt-3 rounded-inner bg-danger-bg px-2 py-1 text-md text-danger break-words">{actionError}</p>
      )}
      {view === null && (sentWaiting.length > 0 || sentHeld.length > 0) && (
        <div className="flex flex-col gap-4 pt-3">
          {sentWaiting.length > 0 && (
            <section className="flex flex-col">
              <SectionHeader title="Waiting" count={sentWaiting.length} />
              <ListGroup label="Waiting">
                {visibleRows(sentWaiting, shown.sentWaiting === true).map((task) => (
                  <ListRow key={`sent-off:${task.name}`} title={wrapTitle(task.title.trim() || task.name)}
                    line={wrapLine(`${task.name} · sent, not yet collected`)}
                    trailing={<Button look="quiet" waiting={busyName === task.name}
                      onClick={() => onHold(task.name)}>Hold</Button>} />
                ))}
              </ListGroup>
              {sentWaiting.length > GROUP_LIMIT && shown.sentWaiting !== true && (
                <ShowAll onShow={() => show("sentWaiting")} />
              )}
            </section>
          )}
          {sentHeld.length > 0 && (
            <section className="flex flex-col">
              <SectionHeader title="Held" count={sentHeld.length} />
              <ListGroup label="Held">
                {visibleRows(sentHeld, shown.sentHeld === true).map((task) => (
                  <ListRow key={`sent-held-off:${task.name}`} title={wrapTitle(task.title.trim() || task.name)}
                    line={wrapLine(`${task.name} · sent, not yet collected`)}
                    trailing={<Button look="quiet" waiting={busyName === task.name}
                      onClick={() => onRelease(task.name)}>Release</Button>} />
                ))}
              </ListGroup>
              {sentHeld.length > GROUP_LIMIT && shown.sentHeld !== true && (
                <ShowAll onShow={() => show("sentHeld")} />
              )}
            </section>
          )}
        </div>
      )}
      {view !== null && (
        <div className="flex flex-col gap-4 pt-1">
          <StatusSummary view={view} />
          <FactoryWaiting reply={reply} marks={marks} onOpen={onOpenChange} focusTask={focusTask} onFocused={onFocused} />
          {(inboxUnset || inboxUnavailable) && (
            <p className="text-sm text-text-secondary">
              {inboxUnset ? INBOX_UNSET_WORDS : `Inbox: ${NOT_AVAILABLE_YET}.`}
            </p>
          )}
          {state.kind === "empty" && (
            <ListGroup label="Being built">
              <ListRow title={wrapTitle(state.title)} line={wrapLine(state.body)}
                trailing={<Button look="quiet" onClick={onRetry} waiting={loading}>{FACTORY_RELOAD_LABEL}</Button>} />
            </ListGroup>
          )}

          {hasPart("running") && (
            <section className="flex flex-col">
              <SectionHeader title="Running" count={view.running?.length} />
              {visibleRows(view.running ?? [], shown.running === true).length > 0 && (
                <ListGroup label="Running">
                  {visibleRows(view.running ?? [], shown.running === true).map((lane, index) => (
                    <ListRow key={`${lane.lane}:${lane.task}:${index}`}
                      title={wrapTitle(lane.title)}
                      line={wrapLine(`${lane.task} · Lane ${lane.lane} · ${lane.duration}`)}
                      trailing={<StatusPill status="running" />} />
                  ))}
                </ListGroup>
              )}
              {(view.running?.length ?? 0) > GROUP_LIMIT && shown.running !== true && (
                <ShowAll onShow={() => show("running")} />
              )}
            </section>
          )}

          {hasPart("waiting") && (
            <section className="flex flex-col">
              <SectionHeader
                title="Waiting"
                count={view.waiting !== null
                  ? view.waiting.tasks.length + view.waiting.rest + sentWaiting.length
                  : sentWaiting.length} />
              {(() => {
                type WaitingItem = { kind: "queued"; id: string; title: string } | { kind: "sent"; task: FactoryInboxTask };
                const items: WaitingItem[] = [];
                if (view.waiting !== null) {
                  for (const task of view.waiting.tasks) items.push({ kind: "queued", ...task });
                }
                for (const task of sentWaiting) items.push({ kind: "sent", task });
                const rows = visibleRows(items, shown.waiting === true);
                if (rows.length === 0) return null;
                return (
                  <ListGroup label="Waiting">
                    {rows.map((item, index) => item.kind === "queued" ? (
                      <ListRow key={`queued:${item.id}:${index}`} title={wrapTitle(item.title)} line={wrapLine(item.id)}
                        trailing={<StatusPill status="queued" />} />
                    ) : (
                      <ListRow key={`sent:${item.task.name}`} title={wrapTitle(item.task.title.trim() || item.task.name)}
                        line={wrapLine(`${item.task.name} · sent, not yet collected`)}
                        trailing={<Button look="quiet" waiting={busyName === item.task.name}
                          onClick={() => onHold(item.task.name)}>Hold</Button>} />
                    ))}
                  </ListGroup>
                );
              })()}
              {view.waiting !== null && view.waiting.rest > 0 && (
                <p className="text-sm mt-1 text-text-secondary">{view.waiting.rest} more waiting.</p>
              )}
              {(() => {
                if (view.waiting === null) return sentWaiting.length > GROUP_LIMIT && shown.waiting !== true;
                return view.waiting.tasks.length + sentWaiting.length > GROUP_LIMIT && shown.waiting !== true;
              })() && <ShowAll onShow={() => show("waiting")} />}
            </section>
          )}

          {hasPart("recent") && (
            <section className="flex flex-col">
              <SectionHeader title="Recent" count={view.recent?.length} />
              {visibleRows(view.recent ?? [], shown.recent === true).length > 0 && (
                <ListGroup label="Recent">
                  {visibleRows(view.recent ?? [], shown.recent === true).map((item, index) => (
                    <ListRow key={`${item.task}:${index}`} title={wrapTitle(item.title)}
                      line={wrapLine(item.passed ? (item.when ? `Passed · ${item.when}` : "Passed") : item.reason)}
                      trailing={<StatusPill status={item.passed ? "passed" : "failed"} />} />
                  ))}
                </ListGroup>
              )}
              {(view.recent?.length ?? 0) > GROUP_LIMIT && shown.recent !== true && (
                <ShowAll onShow={() => show("recent")} />
              )}
            </section>
          )}

          {hasPart("held") && (
            <section className="flex flex-col">
              <SectionHeader
                title="Held"
                count={view.held !== null
                  ? view.held.length + sentHeld.length
                  : sentHeld.length} />
              {(() => {
                type HeldItem = { kind: "held"; id: string; title: string } | { kind: "sent"; task: FactoryInboxTask };
                const items: HeldItem[] = [];
                if (view.held !== null) {
                  for (const task of view.held) items.push({ kind: "held", ...task });
                }
                for (const task of sentHeld) items.push({ kind: "sent", task });
                const rows = visibleRows(items, shown.held === true);
                if (rows.length === 0) return null;
                return (
                  <ListGroup label="Held">
                    {rows.map((item, index) => item.kind === "held" ? (
                      <ListRow key={`held:${item.id}:${index}`} title={wrapTitle(item.title)} line={wrapLine(item.id)}
                        trailing={<StatusPill status="stopped" />} />
                    ) : (
                      <ListRow key={`sent-held:${item.task.name}`} title={wrapTitle(item.task.title.trim() || item.task.name)}
                        line={wrapLine(`${item.task.name} · sent, not yet collected`)}
                        trailing={<Button look="quiet" waiting={busyName === item.task.name}
                          onClick={() => onRelease(item.task.name)}>Release</Button>} />
                    ))}
                  </ListGroup>
                );
              })()}
              {(() => {
                if (view.held === null) return sentHeld.length > GROUP_LIMIT && shown.held !== true;
                return view.held.length + sentHeld.length > GROUP_LIMIT && shown.held !== true;
              })() && <ShowAll onShow={() => show("held")} />}
            </section>
          )}

          {hasPart("usage") && <p className="text-sm text-text-secondary">{view.usageLine}</p>}
          {parts.missing && <p className="text-sm text-text-secondary">{MISSING_DETAILS_WORDS}</p>}
        </div>
      )}
    </>
  );
}

function FactorySheet({ open, reply, loading, error, onClose, onRetry, view, onChoose, factory, now }: {
  open: boolean;
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  view: FactoriesView;
  onChoose: (name: string) => void;
  factory: string | null;
  now?: Date;
}) {
  const online = useOnline();
  const clock = now ?? new Date();
  const own = useFactory(open && factory !== null, factory);
  const shownReply = factory === null ? reply : own.reply;
  const shownLoading = factory === null ? loading : own.loading;
  const shownError = factory === null ? error : own.error;
  const retry = factory === null ? onRetry : () => { void own.reload(); };
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sentTasks, setSentTasks] = useState<FactoryInboxTask[]>([]);
  const [changeTask, setChangeTask] = useState<string | null>(null);
  const [focusTask, setFocusTask] = useState<string | null>(null);
  const [marks, setMarks] = useState<FactoryWaitingMark[] | null>(null);
  const [marksReload, setMarksReload] = useState(0);

  useEffect(() => {
    setActiveFactory(factory);
    return () => { setActiveFactory(null); };
  }, [factory]);

  const inboxLive = useLive<FactoryInboxReply>({
    read: () => getFactoryTasks(undefined, factory),
    active: open,
    online,
    errorFallback: "The factory inbox could not be read.",
  });

  useEffect(() => {
    if (!open) {
      setNewTaskOpen(false);
      setBusyName(null);
      setActionError(null);
      setNotice(null);
      setSentTasks([]);
      setChangeTask(null);
      setFocusTask(null);
      setMarks(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void getFactoryMarks(undefined, factory)
      .then((result) => {
        if (!live) return;
        setMarks(result.kind === "ok" ? result.marks : null);
      })
      .catch(() => {
        if (live) setMarks(null);
      });
    return () => { live = false; };
  }, [open, marksReload]);

  const baseTasks = inboxLive.data?.kind === "ok" ? inboxLive.data.tasks : [];
  const inboxTasks: FactoryInboxTask[] = [];
  const seenNames = new Set<string>();
  for (const task of baseTasks) {
    seenNames.add(task.name);
    inboxTasks.push(task);
  }
  for (const task of sentTasks) {
    if (seenNames.has(task.name)) continue;
    seenNames.add(task.name);
    inboxTasks.push(task);
  }
  const inboxUnset = inboxLive.data?.kind === "unset";
  const inboxUnavailable = inboxLive.data?.kind === "unavailable"
    || (inboxLive.data === null && !inboxLive.loading && inboxLive.error !== null);

  const hold = async (name: string) => {
    setBusyName(name);
    setActionError(null);
    try {
      const held = await holdFactoryTask(name, undefined, factory);
      setSentTasks((prev) => prev.map((item) => (item.name === name ? held : item)));
      await inboxLive.reload();
    } catch (cause) {
      setActionError(cause instanceof Error && cause.message ? cause.message : "The task could not be held.");
    } finally {
      setBusyName(null);
    }
  };

  const release = async (name: string) => {
    setBusyName(name);
    setActionError(null);
    try {
      const released = await releaseFactoryTask(name, undefined, factory);
      setSentTasks((prev) => prev.map((item) => (item.name === name ? released : item)));
      await inboxLive.reload();
    } catch (cause) {
      setActionError(cause instanceof Error && cause.message ? cause.message : "The task could not be released.");
    } finally {
      setBusyName(null);
    }
  };

  const sent = (task: FactoryInboxTask) => {
    setSentTasks((prev) => [...prev.filter((item) => item.name !== task.name), task]);
    setNotice(SENT_TO_INBOX_WORDS);
    setNewTaskOpen(false);
    void inboxLive.reload();
  };

  if (open && changeTask !== null) {
    return (
      <ChangeOpenSheet key={changeTask} open task={changeTask} factory={factory}
        onClose={() => {
          setFocusTask(changeTask);
          setChangeTask(null);
          setMarksReload((count) => count + 1);
        }} />
    );
  }

  if (open && newTaskOpen) {
    return (
      <NewTaskSheet open onClose={() => setNewTaskOpen(false)} onSent={sent}
        inboxTasks={inboxTasks} inboxUnset={inboxUnset} inboxUnavailable={inboxUnavailable}
        now={clock} />
    );
  }

  const footer = (
    <Button wide onClick={() => setNewTaskOpen(true)} disabled={!online}
      why={!online ? "You're offline" : undefined}>
      {NEW_TASK_LABEL}
      {!online && <span className="sr-only">{". You're offline"}</span>}
    </Button>
  );

  return (
    <Sheet open={open} title="Factory" onClose={onClose} footer={footer} byAddress>
      {open && (
        <>
          {view.picker && <FactoryPicker view={view} onChoose={onChoose} />}
          <BeingBuiltBody reply={shownReply} marks={marks} loading={shownLoading} error={shownError} online={online}
            now={clock} onRetry={retry} inboxTasks={inboxTasks}
            inboxUnset={inboxUnset} inboxUnavailable={inboxUnavailable}
            notice={notice} actionError={actionError} busyName={busyName}
            onHold={(name) => { void hold(name); }} onRelease={(name) => { void release(name); }}
            onOpenChange={setChangeTask} focusTask={focusTask}
            onFocused={() => setFocusTask(null)} />
        </>
      )}
    </Sheet>
  );
}

export function BeingBuiltSheet({ open, reply, loading, error, onClose, onRetry, initialFactory = null, now }: {
  open: boolean;
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  initialFactory?: string | null;
  now?: Date;
}) {
  const [factoriesReply, setFactoriesReply] = useState<FactoriesReply | null>(null);
  const [chosenName, setChosenName] = useState<string | null>(initialFactory);

  useEffect(() => {
    if (!open) {
      setFactoriesReply(null);
      setChosenName(initialFactory);
      return;
    }
    setChosenName(initialFactory);
    let live = true;
    void getFactories()
      .then((result) => {
        if (live) setFactoriesReply(result);
      })
      .catch(() => {
        if (live) setFactoriesReply(null);
      });
    return () => { live = false; };
  }, [open, initialFactory]);

  const view = factoriesView(factoriesReply, chosenName);
  const choose = (name: string) => {
    rememberChosenFactory(name);
    setChosenName(name);
  };
  const factory = open && view.picker ? view.chosen : null;
  const key = view.picker ? `factory:${view.chosen}` : "factory:single";

  return (
    <FactorySheet key={key} open={open} reply={reply} loading={loading} error={error}
      onClose={onClose} onRetry={onRetry} view={view} onChoose={choose} factory={factory}
      now={now} />
  );
}
