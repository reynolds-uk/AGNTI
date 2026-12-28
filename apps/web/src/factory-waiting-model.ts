// The waiting patches field on the factory status: its checks, totals and
// newest-first rows for the **Waiting to be applied** group.
import { when } from "./dates.ts";
import type { FactoryReply } from "./factory-model.ts";

export const MAX_WAITING = 400;
export const MAX_PATHS = 8;
export const MAX_TASK_ID = 160;
export const MAX_WHEN = 40;
export const MAX_PATH = 200;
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

/** A whole number with thousands separators. */
export function formatCount(value: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0";
  const whole = Math.trunc(value);
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** One sentence of totals for the waiting changes. */
export function waitingWords(total: number, files: number): string {
  const changeWord = total === 1 ? "change" : "changes";
  const fileWord = files === 1 ? "file" : "files";
  const verb = total === 1 ? "is" : "are";
  return `${formatCount(total)} ${changeWord} touching ${formatCount(files)} ${fileWord} ${verb} waiting to be applied.`;
}

/** The counts line for one change. */
export function changeCounts(files: number, added: number, removed: number): string {
  const fileWord = files === 1 ? "file" : "files";
  const lineWord = added === 1 ? "line" : "lines";
  return `${formatCount(files)} ${fileWord}, ${formatCount(added)} ${lineWord} added, ${formatCount(removed)} removed`;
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

/** The waiting field as the screen shows it, or null when there is nothing valid to show. */
export function waitingView(value: unknown): FactoryWaitingView | null {
  const waiting = parseWaiting(value);
  if (waiting === null) return null;
  const words = waitingWords(waiting.total, waiting.files);
  return {
    total: waiting.total,
    files: waiting.files,
    added: waiting.added,
    removed: waiting.removed,
    words,
    sentence: words,
    rows: newestFirst(waiting.changes).map((change) => ({
      task: change.task,
      when: readableWhen(change.at),
      counts: changeCounts(change.files, change.added, change.removed),
      paths: [...change.paths],
      closed: change.closed,
    })),
  };
}

/** The waiting view carried by a factory reply, when its status has a valid field. */
export function waitingFromReply(reply: FactoryReply | null): FactoryWaitingView | null {
  if (reply === null || !reply.on || !("status" in reply)) return null;
  return waitingView((reply.status as { waiting?: unknown }).waiting);
}
