// The quiet "This was wrong" button and its optional note.

import { useState } from "react";
import { CloudOff, Flag } from "lucide-react";
import { Button, ErrorState, Field, useOnline } from "./ui.tsx";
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

export function WrongButton({ kind, about, quiet = false }: {
  kind: "answer" | "job" | "screen";
  about: string;
  /** Draw the trigger as a quiet icon button: used only under a Chat answer. */
  quiet?: boolean;
}) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const showTrigger = !panelOpen && sentStatus === null;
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
    <div className="flex flex-col gap-3">
      <p role="status" className="sr-only">{feedbackAnnouncement(state)}</p>
      {showTrigger && (
        quiet ? (
          <div>
            <button type="button"
              aria-label={FEEDBACK_BUTTON_LABEL}
              aria-description={outerWhy}
              title={outerWhy ?? FEEDBACK_BUTTON_LABEL}
              disabled={outerDisabled && !outerWhy}
              aria-disabled={outerDisabled && outerWhy ? true : undefined}
              onClick={outerDisabled ? undefined : () => setOpen(true)}
              className="answer-action size-11 shrink-0">
              <Flag aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            </button>
          </div>
        ) : (
          <div>
            <Button look="quiet" disabled={outerDisabled} why={outerWhy} onClick={() => setOpen(true)}>
              {FEEDBACK_BUTTON_LABEL}
              {outerWhy && <span className="sr-only">{". "}{outerWhy}</span>}
            </Button>
          </div>
        )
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
                onClick={() => { setOpen(false); setNote(""); setError(null); }}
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
                onClick={() => { setOpen(false); setNote(""); setError(null); }}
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
