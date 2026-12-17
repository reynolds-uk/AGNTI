// The "This was wrong" note: what it accepts, and how it turns into the body sent to the Record.

import type { FeedbackBody, FeedbackKind } from "./feedback-api.ts";

const KINDS: FeedbackKind[] = ["answer", "job", "screen"];

export function checkFeedback(f: { kind: string; about: string; note: string }):
  { ok: true; body: FeedbackBody } | { ok: false; error: string } {
  if (!KINDS.includes(f.kind as FeedbackKind)) {
    return { ok: false, error: "Pick answer, job or screen." };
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
