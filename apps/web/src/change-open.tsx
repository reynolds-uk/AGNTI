// Opens one waiting change in the review sheet: reading, ready to read, not
// set up, no longer waiting, offline or a plain failure with Try again.
import { useEffect, useRef, useState } from "react";
import { getFactoryChange } from "./factory-api.ts";
import type { FactoryChangeReply } from "./factory-api.ts";
import type { ReviewMark } from "./change-review-model.ts";
import {
  MARKS_FAILED_PROBLEM,
  finishReviewMark,
  initialReviewMarks,
  putFactoryMark,
  startReviewMark,
} from "./change-open-model.ts";
import type { ReviewMarksState } from "./change-open-model.ts";
import { ChangeReview } from "./change-review.tsx";
import { Sheet } from "./overlays.tsx";
import { Button, ErrorState, ListGroup, ListRow, SkeletonRows, useOnline } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

export const CHANGE_REVIEW_TITLE = "Review a change";
export const CHANGE_LOADING_LABEL = "Reading a change";
export const CHANGE_NOT_SET_UP = "Reviewing changes is not set up.";
export const CHANGE_NOT_SET_UP_HINT =
  "Set the folder of changes in the configuration file (AGNTI_FACTORY_CHANGES).";
export const CHANGE_NOT_FOUND = "This change is no longer waiting.";
export const CHANGE_ERROR_TITLE = "Couldn't load the change";
export const CHANGE_ERROR_REASON = "The change could not be read.";
export const CHANGE_OFFLINE_TITLE = "You're offline";
export const CHANGE_OFFLINE_BODY = "The change can't be read until you're back online.";
export const CHANGE_OFFLINE_WHY = "You're offline";
export const CHANGE_RETRY_LABEL = "Try again";

function announcement(reply: FactoryChangeReply | null, loading: boolean): string {
  if (loading) return CHANGE_LOADING_LABEL;
  if (reply === null) return "";
  switch (reply.kind) {
    case "ok":
      return "Change loaded.";
    case "not-set-up":
      return CHANGE_NOT_SET_UP;
    case "not-found":
      return CHANGE_NOT_FOUND;
    case "offline":
      return "You're offline.";
    case "failed":
      return "";
  }
}

export function ChangeOpenSheet({ open, task, onClose, factory = null }: {
  open: boolean;
  task: string | null;
  onClose: () => void;
  factory?: string | null;
}) {
  const online = useOnline();
  const [reply, setReply] = useState<FactoryChangeReply | null>(null);
  const [marks, setMarks] = useState<ReviewMarksState | null>(null);
  const [pending, setPending] = useState(false);
  const [tries, setTries] = useState(0);
  const sendId = useRef(0);
  const loading = open && online && (pending || reply === null);
  const shownLoading = useShownLoading(loading);

  useEffect(() => {
    sendId.current += 1;
    if (!open || task === null) {
      setPending(false);
      setReply(null);
      setMarks(null);
      return;
    }
    if (!online) {
      setPending(false);
      setReply((current) => (
        current?.kind === "ok" && current.task === task ? current : { kind: "offline" }
      ));
      return;
    }
    let live = true;
    setPending(true);
    setReply(null);
    setMarks(null);
    void getFactoryChange(task, undefined, factory)
      .then((result) => {
        if (!live) return;
        setReply(result);
        setMarks(result.kind === "ok" ? initialReviewMarks(result) : null);
        setPending(false);
      })
      .catch((cause) => {
        if (!live) return;
        setReply({
          kind: "failed",
          reason: cause instanceof Error && cause.message ? cause.message : CHANGE_ERROR_REASON,
        });
        setMarks(null);
        setPending(false);
      });
    return () => { live = false; };
  }, [open, task, online, tries, factory]);

  const retry = () => setTries((count) => count + 1);
  const shown: FactoryChangeReply | null = reply?.kind === "ok" ? reply : !online ? { kind: "offline" } : reply;
  const activeMarks = shown?.kind === "ok" ? marks ?? initialReviewMarks(shown) : null;

  const markChange = (chosen: ReviewMark | null, note: string) => {
    if (shown?.kind !== "ok" || activeMarks === null || !online) return;
    const next = startReviewMark(activeMarks, chosen, note);
    if (next === activeMarks) return;
    setMarks(next);
    const id = ++sendId.current;
    const taskName = shown.task;
    void putFactoryMark(taskName, next.mark, next.note, undefined, factory)
      .then((result) => {
        if (sendId.current !== id) return;
        setMarks((current) => (current === null ? null : finishReviewMark(current, result)));
      })
      .catch((cause) => {
        if (sendId.current !== id) return;
        const reason = cause instanceof Error && cause.message ? cause.message : MARKS_FAILED_PROBLEM;
        setMarks((current) => (
          current === null ? null : finishReviewMark(current, { kind: "failed", reason })
        ));
      });
  };

  return (
    <Sheet open={open} title={CHANGE_REVIEW_TITLE} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p role="status" className="sr-only">{announcement(shown, loading)}</p>
        {loading && shownLoading && <SkeletonRows rows={3} label={CHANGE_LOADING_LABEL} />}
        {!loading && shown?.kind === "not-set-up" && (
          <div className="flex flex-col gap-2">
            <p className="text-md text-text">{CHANGE_NOT_SET_UP}</p>
            <p className="break-words text-sm text-text-secondary">{CHANGE_NOT_SET_UP_HINT}</p>
          </div>
        )}
        {!loading && shown?.kind === "not-found" && (
          <p className="text-md text-text-secondary">{CHANGE_NOT_FOUND}</p>
        )}
        {!loading && shown?.kind === "offline" && (
          <ListGroup label={CHANGE_REVIEW_TITLE}>
            <ListRow
              title={<span className="break-words">{CHANGE_OFFLINE_TITLE}</span>}
              line={<span className="break-words">{CHANGE_OFFLINE_BODY}</span>}
              trailing={(
                <Button look="secondary" disabled={!online}
                  why={!online ? CHANGE_OFFLINE_WHY : undefined}
                  onClick={online ? retry : undefined}>
                  {CHANGE_RETRY_LABEL}
                  {!online && <span className="sr-only">{". "}{CHANGE_OFFLINE_WHY}</span>}
                </Button>
              )} />
          </ListGroup>
        )}
        {!loading && shown?.kind === "failed" && (
          <ErrorState title={CHANGE_ERROR_TITLE} reason={shown.reason} onRetry={retry} />
        )}
        {!loading && shown?.kind === "ok" && activeMarks !== null && (
          <ChangeReview
            task={shown.task}
            diff={shown.diff}
            mark={activeMarks.mark}
            note={activeMarks.note}
            saving={activeMarks.saving}
            problem={activeMarks.problem}
            marksDisabled={!online || activeMarks.unset}
            marksUnset={activeMarks.unset}
            marksWhy={!online ? CHANGE_OFFLINE_WHY : null}
            onMark={markChange}
          />
        )}
      </div>
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}

export { ChangeOpenSheet as ChangeOpen };
