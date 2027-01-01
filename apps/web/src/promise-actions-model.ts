// What Today says and sends when a promise is marked done or moved later.
import { shortDay } from "./dates.ts";

export const PROMISE_DONE_LABEL = "Mark done";
export const PROMISE_LATER_LABEL = "Later";
export const PROMISE_OPEN_LABEL = "Open";
export const PROMISE_SET_DAY_LABEL = "Choose a day";
export const PROMISE_SET_DAY_TITLE = "When is this due?";
export const PROMISE_ACTIONS_TITLE = "Promise actions";
export const PROMISE_DONE_NOTICE = "Marked done.";
export const PROMISE_LATER_NOTICE = "Moved later.";
export const PROMISE_UNDO_LABEL = "Undo";
export const PROMISE_UNDO_MS = 10_000;
export const PROMISE_FAILED_REASON = "The promise could not be changed. Try again.";
export const PROMISE_UNDO_FAILED_REASON = "The promise could not be put back. Try again.";
export const PROMISE_LATER_TITLE = "Move this promise later";
export const PROMISE_CHOOSE_DAY_LABEL = "Choose a day";
export const PROMISE_MOVE_LABEL = "Move";
export const PROMISE_DAY_REQUIRED = "Choose a day.";
export const PROMISE_DAY_PAST = "Choose today or a later day.";
export const PROMISE_WORKING_WHY = "Changing the promise.";
export const PROMISE_OFFLINE_WHY = "You're offline";

/** Said when it has another day, with the day. */
export const promiseMovedWords = (due: string, now: Date): string => `Now due ${shortDay(new Date(`${due}T12:00:00`), now)}.`;

/** How a promise stands, where it is opened by itself. */
export function promiseHereWords(done: boolean, due: string | null, now: Date): string {
  if (done) return "Done.";
  if (!isCalendarDay(due)) return "No day yet.";
  const today = calendarDayKey(now), at = new Date(`${due}T12:00:00`);
  return due === today ? "Due today." : `${due < today ? "Overdue. " : ""}Due ${shortDay(at, now)}.`;
}

export type PromiseLaterChoice = "tomorrow" | "next-week" | "chosen";

export const PROMISE_LATER_CHOICES: readonly { value: PromiseLaterChoice; label: string }[] = [
  { value: "tomorrow", label: "Tomorrow" },
  { value: "next-week", label: "Next week" },
  { value: "chosen", label: PROMISE_CHOOSE_DAY_LABEL },
];

export type PromiseDueRequest =
  | { when: "tomorrow" | "next-week" }
  | { due: string };

export function promiseDoneLabel(title: unknown): string {
  return `${PROMISE_DONE_LABEL}: ${cleanPromiseTitle(title)}`;
}

export function promiseLaterLabel(title: unknown): string {
  return `${PROMISE_LATER_LABEL}: ${cleanPromiseTitle(title)}`;
}

export function cleanPromiseTitle(title: unknown): string {
  const clean = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
  return clean === "" ? "A promise" : clean;
}

function safeDate(now: Date): Date {
  return now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
}

/** A local calendar day as YYYY-MM-DD. */
export function calendarDayKey(date: Date): string {
  const day = safeDate(date);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const at = new Date(year, month - 1, day);
  return at.getFullYear() === year && at.getMonth() === month - 1 && at.getDate() === day;
}

export function laterDateKey(
  choice: PromiseLaterChoice,
  now: Date,
  chosen?: string,
): string | null {
  const base = safeDate(now);
  if (choice === "tomorrow" || choice === "next-week") {
    const days = choice === "tomorrow" ? 1 : 7;
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
    return calendarDayKey(next);
  }
  return isCalendarDay(chosen) ? chosen : null;
}

export function promiseLaterRequest(
  choice: PromiseLaterChoice,
  chosen: unknown,
  now: Date,
): { ok: true; body: PromiseDueRequest } | { ok: false; error: string } {
  if (choice === "tomorrow" || choice === "next-week") {
    return { ok: true, body: { when: choice } };
  }
  const value = typeof chosen === "string" ? chosen.trim() : "";
  if (!isCalendarDay(value)) return { ok: false, error: PROMISE_DAY_REQUIRED };
  if (value < calendarDayKey(now)) return { ok: false, error: PROMISE_DAY_PAST };
  return { ok: true, body: { due: value } };
}

export function hidePromise<T extends { id: number }>(
  commitments: readonly T[],
  id: number,
): T[] {
  return commitments.filter((commitment) => commitment.id !== id);
}

export function movePromise<T extends { id: number; due: string | null }>(
  commitments: readonly T[],
  id: number,
  due: string,
): T[] {
  return commitments.map((commitment) => (
    commitment.id === id ? { ...commitment, due } : commitment
  ));
}
