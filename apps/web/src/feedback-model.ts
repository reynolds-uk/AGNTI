// The "This was wrong" note: what it accepts, and how it turns into the body sent to the Record.

import type { FeedbackBody, FeedbackKind } from "./feedback-api.ts";

const KINDS: FeedbackKind[] = ["answer", "job", "screen"];

export function checkFeedback(f: { kind: string; about: string; note: string }):
  { ok: true; body: FeedbackBody } | { ok: false; error: string } {
  if (f === null || typeof f !== "object" || Array.isArray(f)) {
    return { ok: false, error: "Pick answer, job or screen." };
  }
  if (!KINDS.includes(f.kind as FeedbackKind)) {
    return { ok: false, error: "Pick answer, job or screen." };
  }
  if (f.about === undefined || f.note === undefined) {
    throw new TypeError("about and note must be text.");
  }
  if (typeof f.about !== "string" || typeof f.note !== "string") {
    return { ok: false, error: "Enter the about and note as text." };
  }

  const about = f.about.trim();
  const note = f.note.trim();

  if (about.length > 120) {
    return { ok: false, error: "Keep the about under 120 characters." };
  }
  if (note.length > 500) {
    return { ok: false, error: "Keep the note under 500 characters." };
  }

  const body: FeedbackBody = { kind: f.kind as FeedbackKind };
  if (about.length > 0) body.about = about;
  if (note.length > 0) body.note = note;
  return { ok: true, body };
}

export const FEEDBACK_BUTTON_LABEL = "This was wrong";
export const FEEDBACK_NOTE_LABEL = "What was wrong? (optional)";
export const FEEDBACK_SEND_LABEL = "Send";
export const FEEDBACK_CANCEL_LABEL = "Cancel";
export const FEEDBACK_SENDING_LABEL = "Sending the note";
export const FEEDBACK_SENDING_WHY = "Sending the note. Wait for it to finish.";
export const FEEDBACK_SENT_STATUS = "Thanks. You find it under Marked wrong.";
export const FEEDBACK_SENT_WHY = "This note is already sent.";
export const FEEDBACK_EMPTY_HINT = "Add a note, or send it with no note.";
export const FEEDBACK_ERROR_TITLE = "Couldn't send that";
export const FEEDBACK_ERROR_FALLBACK = "Could not send that.";
export const FEEDBACK_RETRY_LABEL = "Try again";
export const FEEDBACK_OFFLINE_TITLE = "You're offline";
export const FEEDBACK_OFFLINE_BODY = "A note can't be sent until you're back online.";
export const FEEDBACK_OFFLINE_WHY = "You're offline";

export interface FeedbackSurfaceInput {
  online: boolean;
  open: boolean;
  note: string;
  waiting: boolean;
  error: string | null;
  sent: boolean;
}

export type FeedbackSurfaceState =
  | {
    kind: "offline";
    title: string;
    body: string;
    why: string;
    open: boolean;
    sent: boolean;
  }
  | { kind: "loading"; label: string; why: string; open: true }
  | { kind: "error"; title: string; reason: string; retryLabel: string; open: true }
  | { kind: "empty"; open: boolean; hint: string | null }
  | { kind: "one"; note: string; open: true }
  | { kind: "sent"; status: string; why: string };

/** Which designed state the "This was wrong" button and note are in for any input. Offline wins. */
export function feedbackSurface(input: FeedbackSurfaceInput): FeedbackSurfaceState {
  const raw: Partial<FeedbackSurfaceInput> =
    input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const online = raw.online === true;
  const open = raw.open === true;
  const waiting = raw.waiting === true;
  const sent = raw.sent === true;
  const hasError = raw.error !== null && raw.error !== undefined;
  const error = typeof raw.error === "string" ? raw.error.trim() : "";
  const note = typeof raw.note === "string" ? raw.note.trim() : "";

  if (!online) {
    return {
      kind: "offline",
      title: FEEDBACK_OFFLINE_TITLE,
      body: FEEDBACK_OFFLINE_BODY,
      why: FEEDBACK_OFFLINE_WHY,
      open,
      sent,
    };
  }
  if (waiting) {
    return {
      kind: "loading",
      label: FEEDBACK_SENDING_LABEL,
      why: FEEDBACK_SENDING_WHY,
      open: true,
    };
  }
  if (sent) {
    return {
      kind: "sent",
      status: FEEDBACK_SENT_STATUS,
      why: FEEDBACK_SENT_WHY,
    };
  }
  if (hasError) {
    const reason = error === "" ? FEEDBACK_ERROR_FALLBACK : error;
    return {
      kind: "error",
      title: FEEDBACK_ERROR_TITLE,
      reason,
      retryLabel: FEEDBACK_RETRY_LABEL,
      open: true,
    };
  }
  if (!open) {
    return { kind: "empty", open: false, hint: null };
  }
  if (note === "") {
    return { kind: "empty", open: true, hint: FEEDBACK_EMPTY_HINT };
  }
  return { kind: "one", note, open: true };
}

/** What the live region says when the feedback surface changes state. Errors are alerts. */
export function feedbackAnnouncement(state: FeedbackSurfaceState): string {
  if (state === null || typeof state !== "object") return "";
  switch (state.kind) {
    case "loading":
      return typeof state.label === "string" ? state.label : "";
    case "offline":
      return state.sent === true ? FEEDBACK_SENT_STATUS : "You're offline.";
    case "sent":
      return typeof state.status === "string" ? state.status : "";
    case "error":
    case "empty":
    case "one":
    default:
      return "";
  }
}
