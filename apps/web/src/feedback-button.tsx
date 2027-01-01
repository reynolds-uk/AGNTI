// The quiet "This was wrong" button and its optional note.

import { useEffect, useRef, useState } from "react";
import { CloudOff } from "lucide-react";
import { Button, cx, ErrorState, Field, useOnline } from "./ui.tsx";
import { sendFeedback } from "./feedback-api.ts";
import {
  FEEDBACK_BUTTON_LABEL,
  FEEDBACK_CANCEL_LABEL,
  FEEDBACK_NOTE_LABEL,
  FEEDBACK_SEND_LABEL,
  FEEDBACK_SENT_STATUS,
  checkFeedback,
  feedbackAnnouncement,
  feedbackSurface,
} from "./feedback-model.ts";

export function WrongButton({ kind, about, onLeave }: {
  kind: "answer" | "job" | "screen";
  about: string;
  /** Given where it is opened from somewhere else, as under an answer in Chat: it starts open, and this is called when it is left. */
  onLeave?: () => void;
}) {
  const online = useOnline();
  const [open, setOpen] = useState(onLeave !== undefined);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    host.current?.querySelector("input")?.focus({ preventScroll: true });
    // It opens at the end of what is read, where the ask box lies over its buttons.
    host.current?.scrollIntoView({ block: "center" });
  }, [open]);
  const [note, setNote] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => { setOpen(false); setNote(""); setError(null); onLeave?.(); };
  const state = feedbackSurface({ online, open, note, waiting, error, sent });

  async function send() {
    const checked = checkFeedback({ kind, about, note });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    setWaiting(true);
    try {
      await sendFeedback(checked.body);
      setWaiting(false);
      setSent(true);
      setOpen(false);
    } catch (err) {
      setWaiting(false);
      setError(err instanceof Error ? err.message : "");
    }
  }

  const sentStatus =
    state.kind === "sent"
      ? state.status
      : state.kind === "offline" && state.sent
        ? FEEDBACK_SENT_STATUS
        : null;
  const panelOpen =
    state.kind === "loading" ||
    state.kind === "error" ||
    state.kind === "one" ||
    ((state.kind === "empty" || state.kind === "offline") && state.open && !(state.kind === "offline" && state.sent));
  const showTrigger = onLeave === undefined && !panelOpen && sentStatus === null;
  const outerDisabled = state.kind === "offline" || state.kind === "sent" || state.kind === "loading";
  const outerWhy =
    state.kind === "offline"
      ? state.why
      : state.kind === "sent"
        ? state.why
        : state.kind === "loading"
          ? state.why
          : undefined;
  const fieldHint =
    state.kind === "loading"
      ? state.why
      : state.kind === "empty" && state.open
        ? state.hint ?? undefined
        : state.kind === "offline" && state.open
          ? state.why
          : undefined;

  return (
    // Under a note and a result it stands in a row of quiet buttons, which begins left of the column. What opens stands in the column.
    <div ref={host} className={cx("flex flex-col gap-3", kind !== "answer" && !showTrigger && "basis-full pl-4 lg:pl-3")}>
      <p role="status" className="sr-only">{feedbackAnnouncement(state)}</p>
      {showTrigger && (
        <div>
          <Button look="quiet" disabled={outerDisabled} why={outerWhy} onClick={() => setOpen(true)}>
            {FEEDBACK_BUTTON_LABEL}
            {outerWhy && <span className="sr-only">{". "}{outerWhy}</span>}
          </Button>
        </div>
      )}
      {sentStatus !== null && (
        <p className="break-words text-md text-text-secondary">{sentStatus}</p>
      )}
      {state.kind === "offline" && !state.sent && (
        <p className="flex items-center gap-2 text-md text-text-secondary">
          <CloudOff aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 break-words"><span className="font-medium text-text">{state.title}.</span> {state.body}</span>
        </p>
      )}
      {panelOpen && (
        <div className="flex flex-col gap-3">
          <Field
            label={FEEDBACK_NOTE_LABEL}
            value={note}
            disabled={state.kind === "loading"}
            hint={fieldHint}
            onChange={(e) => {
              setNote(e.target.value);
              if (error !== null) setError(null);
            }}
          />
          {state.kind === "error" && (
            <ErrorState
              title={state.title}
              reason={state.reason}
              onRetry={() => { void send(); }}
            />
          )}
          {state.kind !== "error" && (
            <div className="flex items-center gap-2">
              <Button
                look="primary"
                waiting={state.kind === "loading"}
                disabled={state.kind === "offline" || state.kind === "loading"}
                why={state.kind === "offline" || state.kind === "loading" ? state.why : undefined}
                onClick={() => { void send(); }}
              >
                {FEEDBACK_SEND_LABEL}
                {(state.kind === "offline" || state.kind === "loading") && (
                  <span className="sr-only">{". "}{state.why}</span>
                )}
              </Button>
              <Button
                look="quiet"
                disabled={state.kind === "loading"}
                why={state.kind === "loading" ? state.why : undefined}
                onClick={leave}
              >
                {FEEDBACK_CANCEL_LABEL}
                {state.kind === "loading" && <span className="sr-only">{". "}{state.why}</span>}
              </Button>
            </div>
          )}
          {state.kind === "error" && (
            <div className="flex items-center gap-2">
              <Button
                look="quiet"
                onClick={leave}
              >
                {FEEDBACK_CANCEL_LABEL}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
