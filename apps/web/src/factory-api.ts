// Reads the factory status from the Record machine and queues, holds or releases tasks.
import { signedOut } from "./signed-out.ts";
import type {
  FactoryInboxReply,
  FactoryInboxTask,
  FactoryLoop,
  FactoryQueue,
  FactoryRecent,
  FactoryReply,
  FactoryRunning,
  FactoryStatus,
  FactoryTask,
  FactoryTaskState,
  FactoryTaskSummary,
  FactoryUsage,
} from "./factory-model.ts";
import type { FactoryTaskBody } from "./factory-task-model.ts";
import { parseIdleSince, parseNeedsYou } from "./factory-needs-model.ts";
import { parseFactoryMarks, parseWaiting } from "./factory-waiting-model.ts";
import type { FactoryWaitingMark } from "./factory-waiting-model.ts";
import { REVIEW_NOTE_LIMIT, normalizeReviewMark } from "./change-review-model.ts";
import type { DiffFile, DiffHunk, DiffLine, ParsedDiff, ReviewMark } from "./change-review-model.ts";
import { FACTORY_NAME, parseFactoriesReply } from "./factories-model.ts";
import type { FactoriesReply } from "./factories-model.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type { FactoryLoop, FactoryReply, FactoryStatus, FactoryTask, FactoryTaskState } from "./factory-model.ts";
export type { FactoryInboxReply, FactoryInboxTask } from "./factory-model.ts";
export type { FactoriesReply, FactoryListEntry } from "./factories-model.ts";

const UNREADABLE = "The reply could not be read.";
const INBOX_UNSET = "The factory inbox is not set up.";
const MAX_TASKS = 200;
const MAX_TITLE = 120;
const MAX_ID = 160;
const MAX_RUNNING = 16;
const MAX_QUEUE = 50;
const MAX_RECENT = 30;
const MAX_REASON = 160;
const MAX_HELD = 200;
const MAX_WHEN = 40;
const MAX_CHANGE_FILES = 200;
const MAX_CHANGE_LINES = 2000;
const MAX_CHANGE_HUNKS = 2000;
const MAX_CHANGE_PATH = 300;
const MAX_CHANGE_TEXT = 400;
const MAX_CHANGE_HEADER = 1000;
const MAX_MARKED_AT = 40;
const CHANGE_KINDS = new Set(["context", "added", "removed"]);
const CHANGE_TYPES = new Set(["changed", "new", "deleted", "renamed"]);
const MAX_SECONDS = 30 * 24 * 60 * 60;
const LOOPS = new Set<FactoryLoop>(["running", "paused", "stopped"]);
const STATES = new Set<FactoryTaskState>(["waiting", "running", "passed", "failed", "held"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max;
}

function isShortText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function isPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function isSeconds(value: unknown): value is number {
  return isCount(value) && value <= MAX_SECONDS;
}

function isLoop(value: unknown): value is FactoryLoop {
  return typeof value === "string" && LOOPS.has(value as FactoryLoop);
}

function isState(value: unknown): value is FactoryTaskState {
  return typeof value === "string" && STATES.has(value as FactoryTaskState);
}

function isTask(value: unknown): value is FactoryTask {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || value.id.trim() === "") return false;
  if (typeof value.title !== "string" || value.title.length > MAX_TITLE) return false;
  return isState(value.state);
}

function isTaskList(value: unknown): value is FactoryTask[] {
  if (!Array.isArray(value) || value.length > MAX_TASKS) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!isTask(value[index])) return false;
  }
  return true;
}

function checkSummary(value: unknown): FactoryTaskSummary | null {
  if (!isRecord(value)) return null;
  if (!isText(value.id, MAX_ID)) return null;
  if (!isShortText(value.title, MAX_TITLE)) return null;
  return { id: value.id, title: value.title };
}

function checkSummaryList(value: unknown, max: number): FactoryTaskSummary[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const kept: FactoryTaskSummary[] = [];
  for (const item of value) {
    const summary = checkSummary(item);
    if (summary === null) return null;
    kept.push(summary);
  }
  return kept;
}

function checkRunning(value: unknown): FactoryRunning[] | null {
  if (!Array.isArray(value) || value.length > MAX_RUNNING) return null;
  const kept: FactoryRunning[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    if (typeof item.lane !== "number" || !Number.isSafeInteger(item.lane) || item.lane < 1 || item.lane > MAX_RUNNING) {
      return null;
    }
    if (!isText(item.task, MAX_ID)) return null;
    if (!isSeconds(item.seconds)) return null;
    kept.push({ lane: item.lane, task: item.task, seconds: item.seconds });
  }
  return kept;
}

function checkQueue(value: unknown): FactoryQueue | null {
  if (!isRecord(value)) return null;
  if (!Array.isArray(value.tasks) || value.tasks.length > MAX_QUEUE) return null;
  if (!isCount(value.rest)) return null;
  const tasks: FactoryTaskSummary[] = [];
  for (const item of value.tasks) {
    const summary = checkSummary(item);
    if (summary === null) return null;
    tasks.push(summary);
  }
  return { tasks, rest: value.rest };
}

function checkRecent(value: unknown): FactoryRecent[] | null {
  if (!Array.isArray(value) || value.length > MAX_RECENT) return null;
  const kept: FactoryRecent[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    if (!isText(item.task, MAX_ID)) return null;
    if (typeof item.passed !== "boolean") return null;
    if (!isShortText(item.when, MAX_WHEN)) return null;
    if (item.passed) {
      kept.push({ task: item.task, passed: true, when: item.when });
    } else {
      if (!isShortText(item.reason, MAX_REASON)) return null;
      kept.push({ task: item.task, passed: false, when: item.when, reason: item.reason });
    }
  }
  return kept;
}

function checkUsage(value: unknown): FactoryUsage | null {
  if (!isRecord(value)) return null;
  if (!isPercent(value.week) || !isPercent(value.month)) return null;
  return { week: value.week, month: value.month };
}

function parseStatus(value: unknown): FactoryStatus | null {
  if (!isRecord(value)) return null;
  if (typeof value.updatedAt !== "string") return null;
  if (!isLoop(value.loop)) return null;
  if (!isRecord(value.today)) return null;
  if (!isCount(value.today.passed) || !isCount(value.today.failed)) return null;
  if (!isTaskList(value.tasks)) return null;
  const status: FactoryStatus = {
    updatedAt: value.updatedAt,
    loop: value.loop,
    today: { passed: value.today.passed, failed: value.today.failed },
    tasks: value.tasks.map((task) => ({ id: task.id, title: task.title, state: task.state })),
  };
  const running = checkRunning(value.running);
  if (running !== null) status.running = running;
  const queue = checkQueue(value.queue);
  if (queue !== null) status.queue = queue;
  const recent = checkRecent(value.recent);
  if (recent !== null) status.recent = recent;
  const held = checkSummaryList(value.held, MAX_HELD);
  if (held !== null) status.held = held;
  const waiting = parseWaiting(value.waiting);
  if (waiting !== null) status.waiting = waiting;
  const idleSince = parseIdleSince(value.idleSince);
  if (idleSince !== null) status.idleSince = idleSince;
  const needsYou = parseNeedsYou(value.needsYou);
  if (needsYou !== null) status.needsYou = needsYou;
  if (isCount(value.heatStopsToday)) status.heatStopsToday = value.heatStopsToday;
  const usage = checkUsage(value.usage);
  if (usage !== null) status.usage = usage;
  if (isCount(value.passesAllTime)) status.passesAllTime = value.passesAllTime;
  return status;
}

function checkInboxTask(value: unknown): FactoryInboxTask | null {
  if (!isRecord(value)) return null;
  if (typeof value.name !== "string" || value.name.trim() === "") return null;
  if (typeof value.title !== "string") return null;
  if (typeof value.writtenAt !== "string" || value.writtenAt.trim() === "") return null;
  if (typeof value.held !== "boolean") return null;
  return {
    name: value.name,
    title: value.title,
    writtenAt: value.writtenAt,
    held: value.held,
  };
}

async function serverError(res: Response): Promise<string> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && typeof data.error === "string" && data.error.length > 0) {
    return data.error;
  }
  return `Something went wrong (${res.status}).`;
}

async function readReply(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
}

/** The query string for a factory name, or nothing when the name does not fit the rule. */
export function factoryQuery(factory: unknown): string {
  if (typeof factory !== "string" || !FACTORY_NAME.test(factory)) return "";
  return `?factory=${encodeURIComponent(factory)}`;
}

let activeFactory: string | null = null;

/** Sets the factory used by calls that do not name one; the Factory sheet sets its chosen one. */
export function setActiveFactory(factory: string | null): void {
  activeFactory = typeof factory === "string" && FACTORY_NAME.test(factory) ? factory : null;
}

function requestFactory(factory: string | null | undefined): string | null {
  return factory === undefined ? activeFactory : factory;
}

function wellFormed(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i]! + text[i + 1]!;
        i += 1;
      } else {
        out += "\ufffd";
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\ufffd";
    } else {
      out += text[i]!;
    }
  }
  return out;
}

/** Reads every factory the server knows, with just what a picker shows. */
export async function getFactories(fetchFn: FetchLike = fetch): Promise<FactoriesReply> {
  const res = await fetchFn("/api/factories", { method: "GET", credentials: "same-origin" });
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  const data = await readReply(res);
  const parsed = parseFactoriesReply(data);
  if (parsed === null) throw new Error(UNREADABLE);
  return parsed;
}

export async function getFactory(
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryReply> {
  const res = await fetchFn(`/api/factory${factoryQuery(requestFactory(factory))}`, { method: "GET", credentials: "same-origin" });
  if (res.status === 404) return { on: false };
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  const data = await readReply(res);
  try {
    if (!isRecord(data) || typeof data.on !== "boolean") {
      throw new Error(UNREADABLE);
    }
    if (!data.on) return { on: false };
    if (typeof data.problem === "string" && data.problem.length > 0) {
      return { on: true, problem: data.problem };
    }
    const status = parseStatus(data.status);
    if (status !== null) return { on: true, status };
  } catch {
    throw new Error(UNREADABLE);
  }
  throw new Error(UNREADABLE);
}

/** Reads the tasks in the factory inbox, or says it is not set up yet. */
export async function getFactoryTasks(
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryInboxReply> {
  const res = await fetchFn(`/api/factory/tasks${factoryQuery(requestFactory(factory))}`, { method: "GET", credentials: "same-origin" });
  if (res.status === 404) return { kind: "unavailable" };
  if (res.status === 409) {
    const words = await serverError(res);
    if (words === INBOX_UNSET) return { kind: "unset" };
    return { kind: "unset" };
  }
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  const data = await readReply(res);
  try {
    if (!isRecord(data) || !Array.isArray(data.tasks)) throw new Error(UNREADABLE);
    const tasks: FactoryInboxTask[] = [];
    for (const item of data.tasks) {
      const task = checkInboxTask(item);
      if (task === null) throw new Error(UNREADABLE);
      tasks.push(task);
    }
    return { kind: "ok", tasks };
  } catch {
    throw new Error(UNREADABLE);
  }
}

async function postTask(
  path: string,
  body: unknown,
  fetchFn: FetchLike,
): Promise<FactoryInboxTask> {
  const res = await fetchFn(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  const data = await readReply(res);
  try {
    if (!isRecord(data)) throw new Error(UNREADABLE);
    const task = checkInboxTask(data.task);
    if (task === null) throw new Error(UNREADABLE);
    return task;
  } catch {
    throw new Error(UNREADABLE);
  }
}

export async function sendFactoryTask(
  body: FactoryTaskBody,
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryInboxTask> {
  return await postTask(`/api/factory/tasks${factoryQuery(requestFactory(factory))}`, body, fetchFn);
}

export async function holdFactoryTask(
  name: string,
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryInboxTask> {
  return await postTask(
    `/api/factory/tasks/${encodeURIComponent(wellFormed(name))}/hold${factoryQuery(requestFactory(factory))}`,
    {},
    fetchFn,
  );
}

export async function releaseFactoryTask(
  name: string,
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryInboxTask> {
  return await postTask(
    `/api/factory/tasks/${encodeURIComponent(wellFormed(name))}/release${factoryQuery(requestFactory(factory))}`,
    {},
    fetchFn,
  );
}

function isNullableString(value: unknown, max: number): value is string | null {
  return value === null || (typeof value === "string" && value.length <= max);
}

function isLineNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function checkDiffLine(value: unknown): DiffLine | null {
  if (!isRecord(value)) return null;
  if (typeof value.kind !== "string" || !CHANGE_KINDS.has(value.kind)) return null;
  if (typeof value.text !== "string" || value.text.length > MAX_CHANGE_TEXT) return null;
  if (!isLineNumber(value.oldLine) || !isLineNumber(value.newLine)) return null;
  return {
    kind: value.kind as DiffLine["kind"],
    text: value.text,
    oldLine: value.oldLine,
    newLine: value.newLine,
  };
}

function checkDiffHunk(value: unknown): DiffHunk | null {
  if (!isRecord(value)) return null;
  if (typeof value.header !== "string" || value.header.length > MAX_CHANGE_HEADER) return null;
  if (!Array.isArray(value.lines) || value.lines.length > MAX_CHANGE_LINES) return null;
  const lines: DiffLine[] = [];
  for (const item of value.lines) {
    const line = checkDiffLine(item);
    if (line === null) return null;
    lines.push(line);
  }
  return { header: value.header, lines };
}

function checkDiffFile(value: unknown): DiffFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.path !== "string" || value.path.length > MAX_CHANGE_PATH) return null;
  if (!isNullableString(value.oldPath, MAX_CHANGE_PATH)) return null;
  if (typeof value.change !== "string" || !CHANGE_TYPES.has(value.change)) return null;
  if (!isCount(value.added) || !isCount(value.removed)) return null;
  if (typeof value.binary !== "boolean" || typeof value.cut !== "boolean") return null;
  if (!Array.isArray(value.hunks) || value.hunks.length > MAX_CHANGE_HUNKS) return null;
  const hunks: DiffHunk[] = [];
  for (const item of value.hunks) {
    const hunk = checkDiffHunk(item);
    if (hunk === null) return null;
    hunks.push(hunk);
  }
  return {
    path: value.path,
    oldPath: value.oldPath,
    change: value.change as DiffFile["change"],
    added: value.added,
    removed: value.removed,
    binary: value.binary,
    hunks,
    cut: value.cut,
  };
}

function checkDiff(value: unknown): ParsedDiff | null {
  if (!isRecord(value)) return null;
  if (!isCount(value.added) || !isCount(value.removed) || typeof value.cut !== "boolean") return null;
  if (!Array.isArray(value.files) || value.files.length > MAX_CHANGE_FILES) return null;
  const files: DiffFile[] = [];
  for (const item of value.files) {
    const file = checkDiffFile(item);
    if (file === null) return null;
    files.push(file);
  }
  return { files, added: value.added, removed: value.removed, cut: value.cut };
}

function isMarkedAt(value: unknown): value is string | null {
  return value === null || (
    typeof value === "string"
    && value.length > 0
    && value.length <= MAX_MARKED_AT
    && Number.isFinite(Date.parse(value))
  );
}

function checkMarkField(value: unknown): { ok: true; value: ReviewMark | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  const mark = normalizeReviewMark(value);
  return mark === null ? { ok: false } : { ok: true, value: mark };
}

export type FactoryChangeReply =
  | {
    kind: "ok";
    task: string;
    tooLarge: boolean;
    diff: ParsedDiff;
    mark: ReviewMark | null;
    note: string;
    markedAt: string | null;
  }
  | { kind: "not-set-up" }
  | { kind: "not-found" }
  | { kind: "offline" }
  | { kind: "failed"; reason: string };

function checkFactoryChange(value: unknown): {
  task: string;
  tooLarge: boolean;
  diff: ParsedDiff;
  mark: ReviewMark | null;
  note: string;
  markedAt: string | null;
} | null {
  if (!isRecord(value)) return null;
  if (!isText(value.task, MAX_ID)) return null;
  if (typeof value.tooLarge !== "boolean") return null;
  const diff = checkDiff(value.diff);
  if (diff === null) return null;
  let mark: ReviewMark | null = null;
  if (value.mark !== undefined) {
    const read = checkMarkField(value.mark);
    if (!read.ok) return null;
    mark = read.value;
  }
  let note = "";
  if (value.note !== undefined) {
    if (typeof value.note !== "string" || value.note.length > REVIEW_NOTE_LIMIT) return null;
    note = value.note;
  }
  let markedAt: string | null = null;
  if (value.markedAt !== undefined) {
    if (!isMarkedAt(value.markedAt)) return null;
    markedAt = value.markedAt;
  }
  return { task: value.task, tooLarge: value.tooLarge, diff, mark, note, markedAt };
}

/** Reads one waiting change for the review screen, with its files and lines, or a plain state. */
export async function getFactoryChange(
  task: string,
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryChangeReply> {
  const path = `/api/factory/changes/${encodeURIComponent(task)}${factoryQuery(requestFactory(factory))}`;
  let res: Response;
  try {
    res = await fetchFn(path, { method: "GET", credentials: "same-origin" });
  } catch {
    return { kind: "offline" };
  }
  if (res.status === 404) return { kind: "not-found" };
  if (res.status === 409) return { kind: "not-set-up" };
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    return { kind: "failed", reason: await serverError(res) };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { kind: "failed", reason: UNREADABLE };
  }
  const change = checkFactoryChange(data);
  if (change === null) return { kind: "failed", reason: UNREADABLE };
  return {
    kind: "ok",
    task: change.task,
    tooLarge: change.tooLarge,
    diff: change.diff,
    mark: change.mark,
    note: change.note,
    markedAt: change.markedAt,
  };
}

export type FactoryMarksReply =
  | { kind: "ok"; marks: FactoryWaitingMark[] }
  | { kind: "unset" }
  | { kind: "not-set-up" }
  | { kind: "offline" }
  | { kind: "failed"; reason: string };

/** Reads every mark kept on waiting changes, or a plain state when they cannot be read. */
export async function getFactoryMarks(
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryMarksReply> {
  let res: Response;
  try {
    res = await fetchFn(`/api/factory/changes${factoryQuery(requestFactory(factory))}`, { method: "GET", credentials: "same-origin" });
  } catch {
    return { kind: "offline" };
  }
  if (res.status === 409) return { kind: "not-set-up" };
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) return { kind: "failed", reason: await serverError(res) };
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { kind: "failed", reason: UNREADABLE };
  }
  const parsed = parseFactoryMarks(data);
  if (parsed === null) return { kind: "failed", reason: UNREADABLE };
  if (!parsed.kept) return { kind: "unset" };
  return { kind: "ok", marks: parsed.marks };
}

export type FactoryMarkReply =
  | { kind: "kept"; task: string; mark: ReviewMark | null; note: string; markedAt: string | null }
  | { kind: "not-set-up" }
  | { kind: "not-found" }
  | { kind: "offline" }
  | { kind: "failed"; reason: string };

function checkKeptMark(value: unknown): {
  task: string;
  mark: ReviewMark | null;
  note: string;
  markedAt: string | null;
} | null {
  if (!isRecord(value)) return null;
  if (!isText(value.task, MAX_ID)) return null;
  if (!("mark" in value) || !("note" in value) || !("markedAt" in value)) return null;
  const read = checkMarkField(value.mark);
  if (!read.ok) return null;
  if (typeof value.note !== "string" || value.note.length > REVIEW_NOTE_LIMIT) return null;
  if (!isMarkedAt(value.markedAt)) return null;
  return { task: value.task, mark: read.value, note: value.note, markedAt: value.markedAt };
}

/** Keeps, changes or clears one mark on a waiting change. */
export async function putFactoryMark(
  task: string,
  mark: ReviewMark | null,
  note: string,
  fetchFn: FetchLike = fetch,
  factory?: string | null,
): Promise<FactoryMarkReply> {
  const path = `/api/factory/changes/${encodeURIComponent(task)}/mark${factoryQuery(requestFactory(factory))}`;
  let res: Response;
  try {
    res = await fetchFn(path, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ mark, note }),
    });
  } catch {
    return { kind: "offline" };
  }
  if (res.status === 404) return { kind: "not-found" };
  if (res.status === 409) return { kind: "not-set-up" };
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) return { kind: "failed", reason: await serverError(res) };
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { kind: "failed", reason: UNREADABLE };
  }
  const kept = checkKeptMark(data);
  if (kept === null) return { kind: "failed", reason: UNREADABLE };
  return { kind: "kept", task: kept.task, mark: kept.mark, note: kept.note, markedAt: kept.markedAt };
}
