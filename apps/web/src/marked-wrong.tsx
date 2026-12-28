// The Marked wrong sheet: open notes kept in the record until each is settled.
import { useCallback, useEffect, useRef, useState } from "react";
import type { OpenFeedback } from "./feedback-api.ts";
import { closeFeedback, getOpenFeedback } from "./feedback-api.ts";
import {
  MARKED_WRONG_ERROR_REASON,
  MARKED_WRONG_REFUSED_FALLBACK,
  MARKED_WRONG_SETTLED_STATUS,
  MARKED_WRONG_TITLE,
  MARKED_WRONG_TO_SETTLE_TITLE,
  markedWrongAction,
  markedWrongAnnouncement,
  markedWrongSpokenLabel,
  markedWrongSurface,
  settleMarkedWrongList,
} from "./marked-wrong-model.ts";
import { Button, Empty, ErrorState, ListGroup, SectionHeader, SkeletonRows, useOnline } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

export function MarkedWrong() {
  const [notes, setNotes] = useState<OpenFeedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settling, setSettling] = useState<number[]>([]);
  const [refused, setRefused] = useState<Record<number, string>>({});
  const [status, setStatus] = useState<string | null>(null);
  const inFlight = useRef<Set<number>>(new Set());
  const online = useOnline();
  const loading = notes === null;
  const shownLoading = useShownLoading(loading);

  const load = useCallback(async () => {
    setNotes(null);
    setError(null);
    setStatus(null);
    try {
      const next = await getOpenFeedback();
      setNotes(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : MARKED_WRONG_ERROR_REASON);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const state = markedWrongSurface({ online, loading: loading || shownLoading, error, notes });
  const announcement = status ?? markedWrongAnnouncement(state);

  async function settle(id: number) {
    if (!online || inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setStatus(null);
    setRefused((previous) => {
      if (!(id in previous)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setSettling((previous) => (previous.includes(id) ? previous : [...previous, id]));
    try {
      await closeFeedback(id);
      setNotes((previous) => (previous === null ? previous : settleMarkedWrongList(previous, id)));
      setStatus(MARKED_WRONG_SETTLED_STATUS);
    } catch (cause) {
      const words =
        cause instanceof Error && cause.message.trim() !== ""
          ? cause.message
          : MARKED_WRONG_REFUSED_FALLBACK;
      setRefused((previous) => ({ ...previous, [id]: words }));
    } finally {
      inFlight.current.delete(id);
      setSettling((previous) => previous.filter((item) => item !== id));
    }
  }

  return (
    <>
      {state.kind === "list" && (
        <SectionHeader title={MARKED_WRONG_TO_SETTLE_TITLE} count={state.notes.length} />
      )}
      <p role="status" className={status === null ? "sr-only" : "mb-3 break-words text-md text-text-secondary"}>
        {announcement}
      </p>
      {state.kind === "offline" && (
        <ListGroup label={MARKED_WRONG_TITLE}>
          <li className="flex min-h-14 w-full items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-md text-text">{state.title}</span>
              <span className="block break-words text-sm text-text-secondary">{state.body}</span>
            </span>
            <Button look="secondary" disabled why={state.why}>
              Try again<span className="sr-only">{". "}{state.why}</span>
            </Button>
          </li>
        </ListGroup>
      )}
      {state.kind === "loading" && shownLoading && (
        <SkeletonRows rows={2} label={state.label} />
      )}
      {state.kind === "error" && (
        <ErrorState title={state.title} reason={state.reason} onRetry={() => void load()} />
      )}
      {state.kind === "empty" && (
        <Empty title={state.title}>
          <p className="break-words">{state.body}</p>
        </Empty>
      )}
      {state.kind === "list" && (
        <ListGroup label={MARKED_WRONG_TITLE}>
          {state.notes.map((note) => {
            const action = markedWrongAction({
              online,
              settling: settling.includes(note.id),
            });
            const spoken = markedWrongSpokenLabel(action.label, note);
            const buttonLabel = action.kind === "ready" ? spoken : `${spoken}. ${action.why}`;
            const reason = refused[note.id] ?? null;
            return (
              <li key={note.id} className="flex min-w-0 flex-col gap-2 border-b border-border p-4 last:border-b-0">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-text">{note.kindWord}</span>
                  {note.when !== "" && (
                    <span className="text-xs text-text-tertiary">{note.when}</span>
                  )}
                </div>
                {note.about !== null && (
                  <p className="line-clamp-3 whitespace-normal break-words text-md text-text">
                    {note.about}
                  </p>
                )}
                {note.note !== null && (
                  <p className="whitespace-pre-wrap break-words text-md text-text-secondary">
                    {note.note}
                  </p>
                )}
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <Button
                    look="quiet"
                    label={buttonLabel}
                    waiting={action.kind === "settling"}
                    disabled={action.disabled}
                    why={action.why ?? undefined}
                    onClick={() => { void settle(note.id); }}
                  >
                    {action.label}
                    {action.kind !== "ready" && (
                      <span className="sr-only">{". "}{action.why}</span>
                    )}
                  </Button>
                  {reason !== null && (
                    <p role="alert" className="min-w-0 break-words text-sm text-danger">
                      {reason}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ListGroup>
      )}
    </>
  );
}
