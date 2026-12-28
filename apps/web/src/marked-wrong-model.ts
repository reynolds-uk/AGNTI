// What the person marked wrong, listed until each note is settled.
import type { FeedbackKind, OpenFeedback } from "./feedback-api.ts";
import { when } from "./dates.ts";

export const MARKED_WRONG_TITLE = "Marked wrong";
export const MARKED_WRONG_TO_SETTLE_TITLE = "To settle";
export const MARKED_WRONG_ROW_LINE = "What you said was wrong, until it is settled.";
export const MARKED_WRONG_LOADING_LABEL = "Loading what you marked wrong";
export const MARKED_WRONG_ERROR_TITLE = "Couldn't load what you marked wrong";
export const MARKED_WRONG_ERROR_REASON = "What you marked wrong could not be loaded.";
export const MARKED_WRONG_RETRY_LABEL = "Try again";
export const MARKED_WRONG_OFFLINE_TITLE = "You're offline";
export const MARKED_WRONG_OFFLINE_BODY =
  "What you marked wrong can't be loaded until you're back online.";
export const MARKED_WRONG_OFFLINE_WHY = "You're offline";
export const MARKED_WRONG_EMPTY_TITLE = "Nothing is marked wrong.";
export const MARKED_WRONG_EMPTY_BODY =
  "When an answer or a job is wrong, say so with This was wrong. It is kept here until you settle it.";
export const MARKED_WRONG_SETTLE_LABEL = "Mark as settled";
export const MARKED_WRONG_SETTLING_LABEL = "Settling";
export const MARKED_WRONG_SETTLING_WHY = "Settling this note. Wait for it to finish.";
export const MARKED_WRONG_SETTLED_STATUS = "Settled. It is kept in your record.";
export const MARKED_WRONG_REFUSED_FALLBACK = "Could not settle that.";

export type MarkedWrongNote = OpenFeedback;

export interface MarkedWrongRow {
  id: number;
  kind: FeedbackKind;
  kindWord: string;
  about: string | null;
  note: string | null;
  when: string;
}

const KIND_WORDS: Record<FeedbackKind, string> = {
  answer: "Answer",
  job: "Job",
  screen: "Screen",
};

/** One plain word for what a note is about: Answer, Job or Screen. */
export function markedWrongKindWord(kind: FeedbackKind): string {
  return KIND_WORDS[kind] ?? "Answer";
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim() === "" ? null : value;
}

function firstLineOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const line = value.split(/\r?\n/).map((part) => part.trim()).find((part) => part.length > 0);
  return line === undefined ? null : line.replace(/\s+/g, " ");
}

/** The first line that names a note: its about when present, else the first line of its note. */
export function markedWrongFirstLine(note: { about?: unknown; note?: unknown } | null | undefined): string {
  if (note === null || typeof note !== "object") return "";
  return firstLineOf(note.about) ?? firstLineOf(note.note) ?? "";
}

/** A button's spoken name: its visible words and the first line of the note it settles. */
export function markedWrongSpokenLabel(
  label: string,
  note: { about?: unknown; note?: unknown } | null | undefined,
): string {
  const line = markedWrongFirstLine(note);
  return line === "" ? label : `${label}: ${line}`;
}

/** The open notes newest first, each with only what the sheet shows. */
export function markedWrongRows(notes: unknown): MarkedWrongRow[] {
  if (!Array.isArray(notes)) return [];
  const sorted: { note: OpenFeedback; time: number }[] = [];
  for (const value of notes) {
    if (typeof value !== "object" || value === null) continue;
    const note = value as Partial<OpenFeedback>;
    if (typeof note.id !== "number" || !Number.isFinite(note.id)) continue;
    if (note.kind !== "answer" && note.kind !== "job" && note.kind !== "screen") continue;
    const created = typeof note.createdAt === "string" ? new Date(note.createdAt) : new Date(NaN);
    const time = created.getTime();
    sorted.push({
      note: {
        id: note.id,
        kind: note.kind,
        about: cleanText(note.about),
        note: cleanText(note.note),
        createdAt: typeof note.createdAt === "string" ? note.createdAt : "",
      },
      time: Number.isFinite(time) ? time : 0,
    });
  }
  sorted.sort((a, b) => b.time - a.time || b.note.id - a.note.id);
  return sorted.map(({ note, time }) => ({
    id: note.id,
    kind: note.kind,
    kindWord: markedWrongKindWord(note.kind),
    about: note.about,
    note: note.note,
    when: time === 0 ? "" : when(new Date(time)),
  }));
}

export interface MarkedWrongSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  notes: readonly MarkedWrongNote[] | null;
}

export type MarkedWrongSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string; retryLabel: string }
  | { kind: "empty"; title: string; body: string }
  | { kind: "list"; notes: MarkedWrongRow[] };

/** Which designed state the marked-wrong list is in for any input. */
export function markedWrongSurface(input: MarkedWrongSurfaceInput): MarkedWrongSurfaceState {
  const value: unknown = input;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {
      kind: "error",
      title: MARKED_WRONG_ERROR_TITLE,
      reason: MARKED_WRONG_ERROR_REASON,
      retryLabel: MARKED_WRONG_RETRY_LABEL,
    };
  }
  const record = value as Record<string, unknown>;
  const notes = record.notes;
  const loaded = Array.isArray(notes);
  if (record.online !== true && !loaded) {
    return {
      kind: "offline",
      title: MARKED_WRONG_OFFLINE_TITLE,
      body: MARKED_WRONG_OFFLINE_BODY,
      why: MARKED_WRONG_OFFLINE_WHY,
    };
  }
  if (record.error !== null && record.error !== undefined) {
    const reason =
      typeof record.error === "string" && record.error.trim() !== ""
        ? record.error.trim()
        : MARKED_WRONG_ERROR_REASON;
    return {
      kind: "error",
      title: MARKED_WRONG_ERROR_TITLE,
      reason,
      retryLabel: MARKED_WRONG_RETRY_LABEL,
    };
  }
  if (record.loading === true || !loaded) {
    return { kind: "loading", label: MARKED_WRONG_LOADING_LABEL };
  }
  const rows = markedWrongRows(notes);
  if (rows.length === 0) {
    return {
      kind: "empty",
      title: MARKED_WRONG_EMPTY_TITLE,
      body: MARKED_WRONG_EMPTY_BODY,
    };
  }
  return { kind: "list", notes: rows };
}

/** What the live region says when the list changes state. */
export function markedWrongAnnouncement(state: MarkedWrongSurfaceState): string {
  if (state === null || typeof state !== "object") return "";
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
    case "list":
      return "Marked wrong loaded.";
    case "error":
      return "";
  }
}

export type MarkedWrongActionState =
  | { kind: "ready"; label: string; disabled: false; why: null }
  | { kind: "settling"; label: string; disabled: true; why: string }
  | { kind: "offline"; label: string; disabled: true; why: string };

/** One note's Mark as settled button: ready, already settling, or offline. */
export function markedWrongAction(input: { online: boolean; settling: boolean }): MarkedWrongActionState {
  const online = input?.online === true;
  const settling = input?.settling === true;
  if (!online) {
    return {
      kind: "offline",
      label: MARKED_WRONG_SETTLE_LABEL,
      disabled: true,
      why: MARKED_WRONG_OFFLINE_WHY,
    };
  }
  if (settling) {
    return {
      kind: "settling",
      label: MARKED_WRONG_SETTLING_LABEL,
      disabled: true,
      why: MARKED_WRONG_SETTLING_WHY,
    };
  }
  return { kind: "ready", label: MARKED_WRONG_SETTLE_LABEL, disabled: false, why: null };
}

/** The list after one note is settled: that note leaves and the rest stay in order. */
export function settleMarkedWrongList<T extends { id: number }>(
  notes: readonly T[] | null | undefined,
  id: number,
): T[] {
  if (!Array.isArray(notes)) return [];
  return notes.filter((note) => note !== null && typeof note === "object" && note.id !== id);
}
