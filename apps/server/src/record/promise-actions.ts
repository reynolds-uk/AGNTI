// Promise actions are kept as new facts, never by rewriting or superseding the promise.
// Undo takes the fact back, so the promise is exactly as it was.
import type { DatabaseSync } from "node:sqlite";
import type { Item, RecordStore } from "./record.ts";
import { attention, promisesShown } from "../attention/today.ts";
import { lastDaysJobs } from "../brief/from-record.ts";
import { morningBrief } from "../brief/morning.ts";
import { answerTitle, answerWriter } from "../../../../packages/shared/src/answer-place.ts";
import { dayKey, zoneHere } from "../../../../packages/shared/src/day.ts";
import { dueDate } from "../../../../packages/shared/src/due.ts";

type Row = Record<string, unknown>;

export interface PromiseActionState {
  done: boolean;
  due: string | null;
}

export interface PromiseActionResult {
  status: number;
  body: object;
}

const ACTION_LOCATOR = /^promise:(\d+):(done|due)(?::(\d{4}-\d{2}-\d{2}))?$/;

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function addDays(day: string, count: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, date + count));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
}

function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

function dueFromBody(
  body: Record<string, unknown>,
  nowIso: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const hasDue = Object.prototype.hasOwnProperty.call(body, "due");
  const hasWhen = Object.prototype.hasOwnProperty.call(body, "when");
  if (hasDue && hasWhen) return { ok: false, error: "send either due or when" };
  if (!hasDue && !hasWhen) return { ok: false, error: "send a due day" };
  const today = dayKey(new Date(nowIso));
  if (today === "") return { ok: false, error: "the current day cannot be read" };
  if (hasWhen) {
    const when = body.when;
    if (when !== "tomorrow" && when !== "next-week") {
      return { ok: false, error: "when must be tomorrow or next-week" };
    }
    return { ok: true, value: addDays(today, when === "tomorrow" ? 1 : 7) };
  }
  const due = body.due;
  if (!isCalendarDay(due)) {
    return { ok: false, error: "due must be a real day, like 2026-12-26" };
  }
  if (due < today) return { ok: false, error: "due must be today or later" };
  return { ok: true, value: due };
}

function actionText(prefix: string, promiseText: string): string {
  const full = `${prefix}${promiseText}`;
  if (full.length <= 20000) return full;
  const points = Array.from(full);
  return `${points.slice(0, 19999).join("").trimEnd()}…`;
}

function undoUntilFor(item: Item, undoSeconds: number): string {
  const at = Date.parse(item.importedAt);
  return Number.isFinite(at)
    ? new Date(at + undoSeconds * 1000).toISOString()
    : item.importedAt;
}

/** The actions still in force, newest last, keyed by the promise they are about. */
export function activePromiseActions(db: DatabaseSync): Map<number, PromiseActionState> {
  const states = new Map<number, PromiseActionState>();
  const any = db.prepare(
    "SELECT 1 AS found FROM sources WHERE locator LIKE 'promise:%' LIMIT 1",
  ).get() as Row | undefined;
  if (!any) return states;
  const rows = db.prepare(`
    SELECT r.id AS id, s.locator AS locator
    FROM records r JOIN sources s ON s.id = r.source_id
    WHERE s.locator LIKE 'promise:%'
      AND r.kind = 'fact'
      AND r.retracted_at IS NULL
      AND r.superseded_by IS NULL
    ORDER BY r.imported_at ASC, r.id ASC
  `).all() as Row[];
  for (const row of rows) {
    const match = ACTION_LOCATOR.exec(String(row.locator ?? ""));
    if (!match) continue;
    const promiseId = Number(match[1]);
    if (!isId(promiseId)) continue;
    const current = states.get(promiseId) ?? { done: false, due: null };
    if (match[2] === "done") {
      current.done = true;
    } else if (match[3] !== undefined && isCalendarDay(match[3])) {
      current.due = match[3];
    }
    states.set(promiseId, current);
  }
  return states;
}

/** Whether one promise was kept, and the day it is due: the one it was moved to, or else the one its words name. */
export function promiseState(db: DatabaseSync, item: Pick<Item, "id" | "text" | "importedAt">): PromiseActionState {
  const state = activePromiseActions(db).get(item.id), saved = Date.parse(item.importedAt);
  return { done: state?.done === true, due: state?.due ?? dueDate(item.text, new Date(Number.isFinite(saved) ? saved : 0)) };
}

function currentCommitments(
  db: DatabaseSync,
  actions: Map<number, PromiseActionState>,
  nowIso: string,
): { id: number; text: string; due: string | null }[] {
  const doneIds = [...actions.entries()]
    .filter(([, state]) => state.done)
    .map(([id]) => id);
  const rows = db.prepare(`
    SELECT id, text, imported_at FROM records
    WHERE kind = 'commitment'
      AND superseded_by IS NULL
      AND retracted_at IS NULL
      AND confidential = 0
      AND id NOT IN (SELECT value FROM json_each(?))
    ORDER BY CASE WHEN julianday(imported_at) IS NULL THEN 1 ELSE 0 END,
             julianday(imported_at) DESC, id DESC
  `).all(JSON.stringify(doneIds)) as Row[];
  // A promise whose saved time cannot be read is dated from now, as attention() does.
  const nowMs = Date.parse(nowIso);
  const fallbackMs = Number.isFinite(nowMs) ? nowMs : 0;
  return promisesShown(rows.map((row) => {
    const id = Number(row.id);
    const text = String(row.text);
    const savedMs = typeof row.imported_at === "string" ? Date.parse(row.imported_at) : Number.NaN;
    const saved = new Date(Number.isFinite(savedMs) ? savedMs : fallbackMs);
    const moved = actions.get(id)?.due ?? null;
    return { id, text, due: moved ?? dueDate(text, saved) };
  }));
}

/** Today's attention, with done promises left out and moved due days applied. */
export function attentionWithPromiseActions(db: DatabaseSync, nowIso: string) {
  const base = attention(db, nowIso);
  const actions = activePromiseActions(db);
  if (actions.size === 0) return base;
  return { ...base, commitments: currentCommitments(db, actions, nowIso) };
}

/** How many promises are open in all: Today shows a few of them, and says how many more there are. */
function openPromises(db: DatabaseSync): number {
  const done = [...activePromiseActions(db)].filter(([, state]) => state.done).map(([id]) => id);
  const r = db.prepare(`SELECT count(*) AS n FROM records WHERE kind = 'commitment' AND superseded_by IS NULL AND retracted_at IS NULL
    AND confidential = 0 AND id NOT IN (SELECT value FROM json_each(?))`).get(JSON.stringify(done)) as Row;
  return Number(r.n);
}

export function promiseTodayBody(
  db: DatabaseSync,
  now: Date,
): PromiseActionResult {
  try {
    const nowIso = now.toISOString();
    const told = attentionWithPromiseActions(db, nowIso), more = openPromises(db) - told.commitments.length;
    // The zone goes with it, because the phone may be somewhere else: what is due is due on this computer's day.
    return { status: 200, body: { ...told, ...(more > 0 ? { more } : {}), zone: zoneHere() } };
  } catch {
    return { status: 500, body: { error: "the record cannot be read" } };
  }
}

export function promiseBriefBody(
  db: DatabaseSync,
  now: Date,
): PromiseActionResult {
  try {
    const nowIso = now.toISOString();
    const current = attentionWithPromiseActions(db, nowIso);
    const brief = morningBrief({
      now: nowIso,
      approvals: current.approvals,
      commitments: current.commitments.map((commitment) => ({
        text: commitment.text,
        due: commitment.due,
      })),
      ...lastDaysJobs(db, now),
    });
    return { status: 200, body: { ...brief, madeAt: nowIso } };
  } catch {
    return { status: 500, body: { error: "the record cannot be read" } };
  }
}

function promiseForAction(
  store: RecordStore,
  id: number,
  action: "done" | "due",
): { ok: true; promise: Item } | { ok: false; result: PromiseActionResult } {
  if (!isId(id)) return { ok: false, result: { status: 404, body: { error: "no such record" } } };
  const promise = store.get(id);
  if (!promise) return { ok: false, result: { status: 404, body: { error: "no such record" } } };
  if (promise.kind !== "commitment") {
    return {
      ok: false,
      result: {
        status: 400,
        body: {
          error: action === "done"
            ? "only a promise can be marked done"
            : "only a promise can have its due day moved",
        },
      },
    };
  }
  if (promise.retractedAt !== null || promise.supersededBy !== null) {
    return { ok: false, result: { status: 409, body: { error: "this promise is no longer current" } } };
  }
  const state = activePromiseActions(store.db).get(id);
  if (state?.done) {
    return { ok: false, result: { status: 409, body: { error: "this promise is already done" } } };
  }
  return { ok: true, promise };
}

/** The AI whose words a promise is in, when it was kept from an answer. What is noted of it repeats them. */
const writerOf = (promise: Item): string | null => (promise.origin === "inferred" ? answerWriter(promise.source.title) : null);

/** Marks a promise done with a new fact. The promise itself is left untouched. */
export function markPromiseDone(
  store: RecordStore,
  id: number,
  undoSeconds: number,
): PromiseActionResult {
  const checked = promiseForAction(store, id, "done");
  if (!checked.ok) return checked.result;
  const promise = checked.promise, writer = writerOf(promise);
  const sourceId = store.addSource({
    kind: "conversation",
    title: writer === null ? "Today" : answerTitle(writer, "Today"),
    locator: `promise:${id}:done`,
  });
  const item = store.save({
    kind: "fact",
    text: actionText("Marked done: ", promise.text),
    origin: writer === null ? "said" : "inferred",
    sourceId,
    confidential: promise.confidential,
  });
  return {
    status: 201,
    body: { item, undoUntil: undoUntilFor(item, undoSeconds) },
  };
}

/** Moves a promise's due day with a new fact. The promise itself is left untouched. */
export function movePromiseDue(
  store: RecordStore,
  id: number,
  body: Record<string, unknown>,
  nowIso: string,
  undoSeconds: number,
): PromiseActionResult {
  const due = dueFromBody(body, nowIso);
  if (!due.ok) return { status: 400, body: { error: due.error } };
  const checked = promiseForAction(store, id, "due");
  if (!checked.ok) return checked.result;
  const promise = checked.promise, writer = writerOf(promise);
  const sourceId = store.addSource({
    kind: "conversation",
    title: writer === null ? "Today" : answerTitle(writer, "Today"),
    locator: `promise:${id}:due:${due.value}`,
  });
  const item = store.save({
    kind: "fact",
    text: actionText("Moved the due day: ", promise.text),
    origin: writer === null ? "said" : "inferred",
    sourceId,
    confidential: promise.confidential,
  });
  return {
    status: 201,
    body: { item, undoUntil: undoUntilFor(item, undoSeconds), due: due.value },
  };
}
