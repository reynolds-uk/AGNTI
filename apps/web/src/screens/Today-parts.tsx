// Today's promise actions: the notice strip, its undo timer and the state for
// marking a promise done or moving it later.
import { useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { markPromiseDone, movePromiseDue } from "../today-api.ts";
import type { PromiseActionReply, TodayCommitment } from "../today-api.ts";
import {
  PROMISE_DONE_NOTICE,
  PROMISE_FAILED_REASON,
  PROMISE_LATER_NOTICE,
  PROMISE_OFFLINE_WHY,
  PROMISE_UNDO_FAILED_REASON,
  PROMISE_UNDO_LABEL,
  PROMISE_UNDO_MS,
  promiseLaterRequest,
  promiseMovedWords,
} from "../promise-actions-model.ts";
import type { PromiseLaterChoice } from "../promise-actions-model.ts";
import type { TodayLine } from "../today-model.ts";
import { Button, cx } from "../ui.tsx";

type PromiseNotice =
  | {
    id: number;
    kind: "done";
    text: string;
    actionId: number;
    promiseId: number;
  }
  | {
    id: number;
    kind: "due";
    text: string;
    actionId: number;
    promiseId: number;
    previousDue: string | null;
  }
  | { id: number; kind: "error"; text: string };

function errorReason(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message.trim() !== ""
    ? cause.message
    : fallback;
}

export function usePromiseActions({
  canAct,
  commitments,
  now,
  load,
  refreshActionParts,
}: {
  canAct: boolean;
  commitments: TodayCommitment[] | undefined;
  now: Date;
  load: () => void;
  refreshActionParts: () => void;
}) {
  const [hiddenPromises, setHiddenPromises] = useState<ReadonlySet<number>>(() => new Set());
  const [dueOverrides, setDueOverrides] = useState<Readonly<Record<number, string>>>({});
  const [promiseBusy, setPromiseBusy] = useState<number | null>(null);
  const [promiseUndoBusy, setPromiseUndoBusy] = useState(false);
  const [promiseNotice, setPromiseNotice] = useState<PromiseNotice | null>(null);
  const [laterLine, setLaterLine] = useState<TodayLine | null>(null);
  const [promiseMenu, setPromiseMenu] = useState<TodayLine | null>(null);
  const [chosenDay, setChosenDay] = useState("");
  const [laterError, setLaterError] = useState<string | null>(null);
  const [laterBusy, setLaterBusy] = useState(false);
  const noticeId = useRef(0);

  useEffect(() => {
    if (promiseNotice === null || promiseNotice.kind === "error") return;
    const timer = window.setTimeout(() => {
      setPromiseNotice((current) => (current === promiseNotice ? null : current));
    }, PROMISE_UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [promiseNotice]);

  const nextNoticeId = () => {
    noticeId.current += 1;
    return noticeId.current;
  };

  const hidePromiseRow = (id: number) => {
    setHiddenPromises((current) => {
      const next = new Set(current);
      next.add(id);
      return next;
    });
  };

  const showPromiseRow = (id: number) => {
    setHiddenPromises((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  };

  const markDone = async (line: TodayLine) => {
    if (!canAct || promiseBusy !== null || line.promiseId === undefined) return;
    const promiseId = line.promiseId;
    hidePromiseRow(promiseId);
    setPromiseBusy(promiseId);
    setPromiseNotice(null);
    try {
      const reply: PromiseActionReply = await markPromiseDone(promiseId);
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "done",
        text: PROMISE_DONE_NOTICE,
        actionId: reply.item.id,
        promiseId,
      });
      refreshActionParts();
    } catch (cause) {
      showPromiseRow(promiseId);
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "error",
        text: errorReason(cause, PROMISE_FAILED_REASON),
      });
    } finally {
      setPromiseBusy(null);
    }
  };

  const openLater = (line: TodayLine) => {
    setChosenDay("");
    setLaterError(null);
    setLaterLine(line);
  };

  const moveLater = async (choice: PromiseLaterChoice) => {
    const line = laterLine;
    if (!canAct || laterBusy || line === null || line.promiseId === undefined) return;
    const request = promiseLaterRequest(choice, chosenDay, now);
    if (!request.ok) {
      setLaterError(request.error);
      return;
    }
    const promiseId = line.promiseId;
    const currentDue = Object.prototype.hasOwnProperty.call(dueOverrides, promiseId)
      ? dueOverrides[promiseId]
      : commitments?.find((commitment) => commitment.id === promiseId)?.due ?? null;
    setLaterBusy(true);
    setPromiseBusy(promiseId);
    setLaterError(null);
    setPromiseNotice(null);
    try {
      const reply = await movePromiseDue(promiseId, request.body);
      const movedDue = reply.due ?? null;
      if (movedDue !== null) {
        setDueOverrides((current) => ({ ...current, [promiseId]: movedDue }));
      }
      setLaterLine(null);
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "due",
        text: movedDue === null ? PROMISE_LATER_NOTICE : promiseMovedWords(movedDue, now),
        actionId: reply.item.id,
        promiseId,
        previousDue: currentDue,
      });
      refreshActionParts();
    } catch (cause) {
      setLaterError(errorReason(cause, PROMISE_FAILED_REASON));
    } finally {
      setLaterBusy(false);
      setPromiseBusy(null);
    }
  };

  const undoPromise = async () => {
    if (!canAct || promiseNotice === null || promiseNotice.kind === "error" || promiseUndoBusy) return;
    const notice = promiseNotice;
    setPromiseUndoBusy(true);
    try {
      await api.undo(notice.actionId);
      if (notice.kind === "done") {
        showPromiseRow(notice.promiseId);
      } else {
        setDueOverrides((current) => {
          const next = { ...current };
          if (notice.previousDue === null) delete next[notice.promiseId];
          else next[notice.promiseId] = notice.previousDue;
          return next;
        });
      }
      setPromiseNotice(null);
      void load();
    } catch (cause) {
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "error",
        text: errorReason(cause, PROMISE_UNDO_FAILED_REASON),
      });
    } finally {
      setPromiseUndoBusy(false);
    }
  };

  return {
    hiddenPromises,
    dueOverrides,
    promiseBusy,
    promiseUndoBusy,
    promiseNotice,
    laterLine,
    laterBusy,
    promiseMenu,
    setPromiseMenu,
    chosenDay,
    setChosenDay,
    laterError,
    setLaterError,
    setLaterLine,
    markDone,
    openLater,
    moveLater,
    undoPromise,
  };
}

export function PromiseNoticeBar({
  promiseNotice,
  promiseUndoBusy,
  canAct,
  undoPromise,
}: {
  promiseNotice: PromiseNotice | null;
  promiseUndoBusy: boolean;
  canAct: boolean;
  undoPromise: () => Promise<void>;
}) {
  if (promiseNotice === null) return null;
  return (
    <div role={promiseNotice.kind === "error" ? "alert" : "status"}
      className={cx("mb-4 flex min-h-tap items-center justify-between gap-3 rounded-card border px-4 py-2 text-sm",
        promiseNotice.kind === "error"
          ? "border-danger bg-danger-bg text-danger"
          : "border-border bg-surface text-text")}>
      <span className="min-w-0 flex-1 break-words">{promiseNotice.text}</span>
      {promiseNotice.kind !== "error" && (
        <Button look="quiet" waiting={promiseUndoBusy}
          disabled={!canAct} why={!canAct ? PROMISE_OFFLINE_WHY : undefined}
          onClick={() => void undoPromise()}>
          {PROMISE_UNDO_LABEL}
        </Button>
      )}
    </div>
  );
}
