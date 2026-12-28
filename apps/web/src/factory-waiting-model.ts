// The waiting patches field on the factory status: its checks, totals and
// newest-first rows for the **Waiting to be applied** group.
import { when } from "./dates.ts";
import { countWords } from "./count-words.ts";
import type { FactoryReply } from "./factory-model.ts";
import { REVIEW_MARKS, REVIEW_NOTE_LIMIT, normalizeReviewMark } from "./change-review-model.ts";
import type { ReviewMark } from "./change-review-model.ts";

export const MAX_WAITING = 400;
export const MAX_PATHS = 8;
export const MAX_TASK_ID = 160;
export const MAX_WHEN = 40;
export const MAX_PATH = 200;
export const MAX_MARKS = 1000;
export const WAITING_ROW_LIMIT = 20;

export interface FactoryWaitingChange {
  task: string;
  at: string;
  files: number;
  added: number;
  removed: number;
  paths: string[];
  closed: boolean;
}

export interface FactoryWaiting {
  total: number;
  files: number;
  added: number;
  removed: number;
  changes: FactoryWaitingChange[];
}

export interface FactoryWaitingRow {
  task: string;
  when: string;
  counts: string;
  paths: string[];
  closed: boolean;
  mark: ReviewMark | null;
  badge: string | null;
}

export interface FactoryWaitingMark {
  task: string;
  mark: ReviewMark | null;
  note: string;
  markedAt: string;
}

export interface FactoryMarks {
  kept: boolean;
  marks: FactoryWaitingMark[];
}

export interface FactoryWaitingMarksCount {
  looksRight: number;
  setAside: number;
  notRead: number;
}

export interface FactoryWaitingView {
  total: number;
  files: number;
  added: number;
  removed: number;
  words: string;
  sentence: string;
  rows: FactoryWaitingRow[];
}

declare module "./factory-model.ts" {
  interface FactoryStatus {
    waiting?: FactoryWaiting;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max;
}

function isRelativePath(value: unknown): value is string {
  if (typeof value !== "string" || value === "" || value.length > MAX_PATH) return false;
  if (value !== value.trim()) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:/.test(value)) return false;
  if (value.split(/[\\/]/).includes("..")) return false;
  return true;
}

function checkChange(value: unknown): FactoryWaitingChange | null {
  if (!isRecord(value)) return null;
  const { task, at, files, added, removed, paths, closed } = value;
  if (!isText(task, MAX_TASK_ID)) return null;
  if (!isText(at, MAX_WHEN)) return null;
  if (!isCount(files) || !isCount(added) || !isCount(removed)) return null;
  if (!Array.isArray(paths) || paths.length > MAX_PATHS) return null;
  if (typeof closed !== "boolean") return null;
  const keptPaths: string[] = [];
  for (const path of paths) {
    if (!isRelativePath(path)) return null;
    keptPaths.push(path);
  }
  return { task, at, files, added, removed, paths: keptPaths, closed };
}

/** Checks the optional waiting field, or returns null when it is absent or malformed. */
export function parseWaiting(value: unknown): FactoryWaiting | null {
  if (!isRecord(value)) return null;
  const { total, files, added, removed, changes } = value;
  if (!isCount(total) || !isCount(files) || !isCount(added) || !isCount(removed)) return null;
  if (!Array.isArray(changes) || changes.length > MAX_WAITING) return null;
  const kept: FactoryWaitingChange[] = [];
  for (const item of changes) {
    const change = checkChange(item);
    if (change === null) return null;
    kept.push(change);
  }
  return { total, files, added, removed, changes: kept };
}

export const checkWaiting = parseWaiting;

function isMarkedAt(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_WHEN
    && Number.isFinite(Date.parse(value));
}

function checkWaitingMark(value: unknown): FactoryWaitingMark | null {
  if (!isRecord(value)) return null;
  const { task, mark, note, markedAt } = value;
  if (!isText(task, MAX_TASK_ID)) return null;
  if (mark !== null && normalizeReviewMark(mark) === null) return null;
  if (typeof note !== "string" || note.length > REVIEW_NOTE_LIMIT) return null;
  if (!isMarkedAt(markedAt)) return null;
  return {
    task,
    mark: mark === null ? null : normalizeReviewMark(mark),
    note,
    markedAt,
  };
}

/** Checks the marks list reply, or returns null when it is malformed. */
export function parseFactoryMarks(value: unknown): FactoryMarks | null {
  if (!isRecord(value)) return null;
  if (typeof value.kept !== "boolean") return null;
  if (!Array.isArray(value.marks) || value.marks.length > MAX_MARKS) return null;
  if (!value.kept) return { kept: false, marks: [] };
  const marks: FactoryWaitingMark[] = [];
  const seen = new Set<string>();
  for (const item of value.marks) {
    const mark = checkWaitingMark(item);
    if (mark === null) return null;
    if (seen.has(mark.task)) return null;
    seen.add(mark.task);
    marks.push(mark);
  }
  return { kept: true, marks };
}

const MARK_LABELS = new Map(REVIEW_MARKS.map((option) => [option.id, option.label]));

/** The small badge on a waiting change row, or null when it has no mark or note. */
export function waitingMarkBadge(mark: ReviewMark | null, note = ""): string | null {
  if (mark !== null) return MARK_LABELS.get(mark) ?? null;
  return note.trim() === "" ? null : "Note";
}

export const markBadge = waitingMarkBadge;

/** The first line of the waiting list when its marks are readable. */
export function waitingMarksWords(total: number, looksRight: number, setAside: number): string {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const safeLook = Number.isFinite(looksRight) ? Math.min(safeTotal, Math.max(0, Math.trunc(looksRight))) : 0;
  const safeSet = Number.isFinite(setAside)
    ? Math.min(safeTotal - safeLook, Math.max(0, Math.trunc(setAside)))
    : 0;
  const notRead = Math.max(0, safeTotal - safeLook - safeSet);
  const changes = countWords(safeTotal, "change", "changes", undefined, formatCount);
  const lookWords = countWords(safeLook, "looks right", "look right", undefined, formatCount);
  return `${changes} waiting: ${lookWords}, ${formatCount(safeSet)} set aside, ${formatCount(notRead)} not read`;
}

export const waitingCountWords = waitingMarksWords;

function marksByTask(marks: readonly FactoryWaitingMark[] | null | undefined): Map<string, FactoryWaitingMark> | null {
  if (marks === null || marks === undefined) return null;
  const byTask = new Map<string, FactoryWaitingMark>();
  for (const mark of marks) {
    if (!isRecord(mark)) continue;
    if (typeof mark.task !== "string") continue;
    if (mark.mark !== null && normalizeReviewMark(mark.mark) === null) continue;
    if (typeof mark.note !== "string") continue;
    byTask.set(mark.task, {
      task: mark.task,
      mark: mark.mark === null ? null : normalizeReviewMark(mark.mark),
      note: mark.note,
      markedAt: typeof mark.markedAt === "string" ? mark.markedAt : "",
    });
  }
  return byTask;
}

/** A whole number with thousands separators. */
export function formatCount(value: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0";
  const whole = Math.trunc(value);
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** One sentence of totals for the waiting changes. */
export function waitingWords(total: number, files: number): string {
  const changes = countWords(total, "change", "changes", undefined, formatCount);
  const touched = countWords(files, "file", "files", undefined, formatCount);
  const verb = total === 1 ? "is" : "are";
  return `${changes} touching ${touched} ${verb} waiting to be applied.`;
}

/** The counts line for one change. */
export function changeCounts(files: number, added: number, removed: number): string {
  const fileWords = countWords(files, "file", "files", undefined, formatCount);
  const lineWords = countWords(added, "line", "lines", undefined, formatCount);
  return `${fileWords}, ${lineWords} added, ${formatCount(removed)} removed`;
}

function timeKey(at: string): number | null {
  const parsed = Date.parse(at);
  if (!Number.isNaN(parsed)) return parsed;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(at.trim());
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

function readableWhen(at: string): string {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return at.trim();
  return when(new Date(ms));
}

function newestFirst(changes: readonly FactoryWaitingChange[]): FactoryWaitingChange[] {
  const kept = changes.map((change, index) => ({ change, index, time: timeKey(change.at) }));
  kept.sort((a, b) => {
    if (a.time !== null && b.time !== null && a.time !== b.time) return b.time - a.time;
    if ((a.time === null) !== (b.time === null)) return a.time === null ? 1 : -1;
    return b.index - a.index;
  });
  return kept.map((entry) => entry.change);
}

/** The per-mark counts for the waiting changes, ignoring marks for changes no longer waiting. */
export function waitingMarksCount(
  total: number,
  changes: readonly FactoryWaitingChange[],
  marks: readonly FactoryWaitingMark[] | null | undefined,
): FactoryWaitingMarksCount {
  const byTask = marksByTask(marks);
  if (byTask === null) return { looksRight: 0, setAside: 0, notRead: 0 };
  const waiting = new Set(changes.map((change) => change.task));
  let looksRight = 0;
  let setAside = 0;
  for (const [task, mark] of byTask) {
    if (!waiting.has(task)) continue;
    if (mark.mark === "looks-right") looksRight += 1;
    else if (mark.mark === "set-aside") setAside += 1;
  }
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const safeLook = Math.min(safeTotal, looksRight);
  const safeSet = Math.min(safeTotal - safeLook, setAside);
  return { looksRight: safeLook, setAside: safeSet, notRead: Math.max(0, safeTotal - safeLook - safeSet) };
}

/** The waiting field as the screen shows it, or null when there is nothing valid to show. */
export function waitingView(
  value: unknown,
  marks: readonly FactoryWaitingMark[] | null | undefined = null,
): FactoryWaitingView | null {
  const waiting = parseWaiting(value);
  if (waiting === null) return null;
  const byTask = marksByTask(marks);
  const counts = byTask === null ? null : waitingMarksCount(waiting.total, waiting.changes, marks);
  const words = counts === null
    ? waitingWords(waiting.total, waiting.files)
    : waitingMarksWords(waiting.total, counts.looksRight, counts.setAside);
  return {
    total: waiting.total,
    files: waiting.files,
    added: waiting.added,
    removed: waiting.removed,
    words,
    sentence: words,
    rows: newestFirst(waiting.changes).map((change) => {
      const kept = byTask?.get(change.task);
      const mark = kept?.mark ?? null;
      return {
        task: change.task,
        when: readableWhen(change.at),
        counts: changeCounts(change.files, change.added, change.removed),
        paths: [...change.paths],
        closed: change.closed,
        mark,
        badge: byTask === null ? null : waitingMarkBadge(mark, kept?.note ?? ""),
      };
    }),
  };
}

/** The waiting view carried by a factory reply, when its status has a valid field. */
export function waitingFromReply(
  reply: FactoryReply | null,
  marks: readonly FactoryWaitingMark[] | null | undefined = null,
): FactoryWaitingView | null {
  if (reply === null || !reply.on || !("status" in reply)) return null;
  return waitingView((reply.status as { waiting?: unknown }).waiting, marks);
}
