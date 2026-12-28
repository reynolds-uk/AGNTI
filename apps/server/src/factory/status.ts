// T22-07: reads the factory status file the desk copies onto the Record machine.
// Read-only: this module never writes the file and never returns its path or content on error.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

export const MAX_BYTES = 256 * 1024;
export const MAX_TASKS = 200;
export const MAX_TITLE = 120;
export const MAX_ID = 160;
export const MAX_RUNNING = 16;
export const MAX_QUEUE = 50;
export const MAX_RECENT = 30;
export const MAX_NEEDS_YOU = 30;
export const MAX_NEEDS_YOU_TASK = 120;
export const MAX_REASON = 160;
export const MAX_HELD = 200;
export const MAX_WAITING = 400;
export const MAX_PATHS = 8;
export const MAX_PATH = 200;
export const MAX_WHEN = 40;
export const MAX_SECONDS = 30 * 24 * 60 * 60;

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/i;

export type FactoryLoop = "running" | "paused" | "stopped";
export type FactoryTaskState = "waiting" | "running" | "passed" | "failed" | "held";
export type FactoryNeedReason =
  | "failed-every-try"
  | "refused-when-joined"
  | "stopped-by-the-time-limit"
  | "held";

export const FACTORY_LOOPS: readonly FactoryLoop[] = ["running", "paused", "stopped"];
export const FACTORY_TASK_STATES: readonly FactoryTaskState[] = [
  "waiting",
  "running",
  "passed",
  "failed",
  "held",
];
export const FACTORY_NEED_REASONS: readonly FactoryNeedReason[] = [
  "failed-every-try",
  "refused-when-joined",
  "stopped-by-the-time-limit",
  "held",
];

const LOOPS = new Set<string>(FACTORY_LOOPS);
const STATES = new Set<string>(FACTORY_TASK_STATES);
const NEED_REASONS = new Set<string>(FACTORY_NEED_REASONS);
const PLAIN_TASK_NAME = /^[A-Za-z0-9._-]{1,120}$/;
const CLOCK_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

export interface FactoryTask {
  id: string;
  title: string;
  state: FactoryTaskState;
}

export interface FactoryTaskSummary {
  id: string;
  title: string;
}

export interface FactoryRunning {
  lane: number;
  task: string;
  seconds: number;
}

export interface FactoryQueue {
  tasks: FactoryTaskSummary[];
  rest: number;
}

export interface FactoryRecent {
  task: string;
  passed: boolean;
  when: string;
  reason?: string;
}

export interface FactoryNeedYou {
  task: string;
  reason: FactoryNeedReason;
  at: string;
}

export interface FactoryUsage {
  week: number;
  month: number;
}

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

export interface FactoryStatus {
  updatedAt: string;
  loop: FactoryLoop;
  today: { passed: number; failed: number };
  tasks: FactoryTask[];
  running?: FactoryRunning[];
  queue?: FactoryQueue;
  recent?: FactoryRecent[];
  held?: FactoryTaskSummary[];
  heatStopsToday?: number;
  usage?: FactoryUsage;
  waiting?: FactoryWaiting;
  idleSince?: string;
  needsYou?: FactoryNeedYou[];
  passesAllTime?: number;
}

export type FactoryBody =
  | { on: false }
  | { on: true; status: FactoryStatus }
  | { on: true; problem: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max;
}

function isPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function isSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_SECONDS;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "" || value.length > MAX_WHEN) return false;
  const match = ISO_DATE_TIME.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (match[7] !== undefined && (Number(match[7]) > 23 || Number(match[8]) > 59)) return false;
  return !Number.isNaN(Date.parse(value));
}

function isTime(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) return false;
  if (isTimestamp(value)) return true;
  const match = CLOCK_TIME.exec(value);
  if (match === null) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  return hour <= 23 && minute <= 59 && second <= 59;
}

function checkNeedsYou(value: unknown): FactoryNeedYou[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_NEEDS_YOU) return undefined;
  const kept: FactoryNeedYou[] = [];
  for (const item of value) {
    if (!isObject(item)) continue;
    const { task, reason, at } = item;
    if (typeof task !== "string" || !PLAIN_TASK_NAME.test(task)) continue;
    if (task === "." || task === "..") continue;
    if (typeof reason !== "string" || !NEED_REASONS.has(reason)) continue;
    if (!isTime(at)) continue;
    kept.push({ task, reason: reason as FactoryNeedReason, at });
  }
  return kept;
}

function checkSummary(value: unknown): FactoryTaskSummary | null {
  if (!isObject(value)) return null;
  const { id, title } = value;
  if (!isText(id, MAX_ID)) return null;
  if (typeof title !== "string" || title.length > MAX_TITLE) return null;
  return { id, title };
}

function checkSummaryList(value: unknown, max: number): FactoryTaskSummary[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined;
  const kept: FactoryTaskSummary[] = [];
  for (const item of value) {
    const summary = checkSummary(item);
    if (summary === null) return undefined;
    kept.push(summary);
  }
  return kept;
}

function checkRunning(value: unknown): FactoryRunning[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_RUNNING) return undefined;
  const kept: FactoryRunning[] = [];
  for (const item of value) {
    if (!isObject(item)) return undefined;
    const { lane, task, seconds } = item;
    if (typeof lane !== "number" || !Number.isSafeInteger(lane) || lane < 1 || lane > MAX_RUNNING) {
      return undefined;
    }
    if (!isText(task, MAX_ID)) return undefined;
    if (!isSeconds(seconds)) return undefined;
    kept.push({ lane, task, seconds });
  }
  return kept;
}

function checkQueue(value: unknown): FactoryQueue | undefined {
  if (!isObject(value)) return undefined;
  const { tasks, rest } = value;
  if (!Array.isArray(tasks) || tasks.length > MAX_QUEUE) return undefined;
  if (!isCount(rest)) return undefined;
  const kept: FactoryTaskSummary[] = [];
  for (const item of tasks) {
    const summary = checkSummary(item);
    if (summary === null) return undefined;
    kept.push(summary);
  }
  return { tasks: kept, rest };
}

function checkRecent(value: unknown): FactoryRecent[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_RECENT) return undefined;
  const kept: FactoryRecent[] = [];
  for (const item of value) {
    if (!isObject(item)) return undefined;
    const { task, passed, when, reason } = item;
    if (!isText(task, MAX_ID)) return undefined;
    if (typeof passed !== "boolean") return undefined;
    if (typeof when !== "string" || when.length > MAX_WHEN) return undefined;
    if (passed) {
      kept.push({ task, passed: true, when });
    } else {
      if (typeof reason !== "string" || reason.length > MAX_REASON) return undefined;
      kept.push({ task, passed: false, when, reason });
    }
  }
  return kept;
}

function checkUsage(value: unknown): FactoryUsage | undefined {
  if (!isObject(value)) return undefined;
  const { week, month } = value;
  if (!isPercent(week) || !isPercent(month)) return undefined;
  return { week, month };
}

function isRelativePath(value: unknown): value is string {
  if (typeof value !== "string" || value === "" || value.length > MAX_PATH) return false;
  if (value !== value.trim()) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:/.test(value)) return false;
  const parts = value.split(/[\\/]/);
  if (parts.includes("..")) return false;
  return true;
}

function checkWaiting(value: unknown): FactoryWaiting | undefined {
  if (!isObject(value)) return undefined;
  const { total, files, added, removed, changes } = value;
  if (!isCount(total) || !isCount(files) || !isCount(added) || !isCount(removed)) return undefined;
  if (!Array.isArray(changes) || changes.length > MAX_WAITING) return undefined;
  const kept: FactoryWaitingChange[] = [];
  for (const item of changes) {
    if (!isObject(item)) return undefined;
    const {
      task,
      at,
      files: itemFiles,
      added: itemAdded,
      removed: itemRemoved,
      paths,
      closed,
    } = item;
    if (!isText(task, MAX_ID)) return undefined;
    if (!isText(at, MAX_WHEN)) return undefined;
    if (!isCount(itemFiles) || !isCount(itemAdded) || !isCount(itemRemoved)) return undefined;
    if (!Array.isArray(paths) || paths.length > MAX_PATHS) return undefined;
    const keptPaths: string[] = [];
    for (const path of paths) {
      if (!isRelativePath(path)) return undefined;
      keptPaths.push(path);
    }
    if (typeof closed !== "boolean") return undefined;
    kept.push({
      task,
      at,
      files: itemFiles,
      added: itemAdded,
      removed: itemRemoved,
      paths: keptPaths,
      closed,
    });
  }
  return { total, files, added, removed, changes: kept };
}

/** Checks a parsed factory status value and keeps only the fields the route reports. */
export function checkFactoryStatus(
  value: unknown,
): { ok: true; status: FactoryStatus } | { ok: false; problem: string } {
  if (!isObject(value)) return { ok: false, problem: "the factory file has a wrong shape" };

  const { updatedAt, loop, today, tasks } = value;
  if (!isTimestamp(updatedAt)) {
    return { ok: false, problem: "the factory file has a wrong shape" };
  }
  if (typeof loop !== "string" || !LOOPS.has(loop)) {
    return { ok: false, problem: "the factory file has a wrong shape" };
  }
  if (!isObject(today) || !isCount(today.passed) || !isCount(today.failed)) {
    return { ok: false, problem: "the factory file has a wrong shape" };
  }
  if (!Array.isArray(tasks)) return { ok: false, problem: "the factory file has a wrong shape" };
  if (tasks.length > MAX_TASKS) {
    return { ok: false, problem: "the factory file has more than 200 tasks" };
  }

  const keptTasks: FactoryTask[] = [];
  for (const task of tasks) {
    if (!isObject(task)) return { ok: false, problem: "the factory file has a wrong shape" };
    const { id, title, state } = task;
    if (!isText(id, MAX_ID)) {
      return { ok: false, problem: "the factory file has a wrong shape" };
    }
    if (typeof title !== "string") return { ok: false, problem: "the factory file has a wrong shape" };
    if (title.length > MAX_TITLE) {
      return { ok: false, problem: "a task title is over 120 characters" };
    }
    if (typeof state !== "string" || !STATES.has(state)) {
      return { ok: false, problem: "the factory file has a wrong shape" };
    }
    keptTasks.push({ id, title, state: state as FactoryTaskState });
  }

  const status: FactoryStatus = {
    updatedAt,
    loop: loop as FactoryLoop,
    today: { passed: today.passed, failed: today.failed },
    tasks: keptTasks,
  };

  const { running, queue, recent, held, heatStopsToday, usage, waiting, idleSince, needsYou, passesAllTime } = value;
  if (running !== undefined) {
    const checked = checkRunning(running);
    if (checked !== undefined) status.running = checked;
  }
  if (queue !== undefined) {
    const checked = checkQueue(queue);
    if (checked !== undefined) status.queue = checked;
  }
  if (recent !== undefined) {
    const checked = checkRecent(recent);
    if (checked !== undefined) status.recent = checked;
  }
  if (held !== undefined) {
    const checked = checkSummaryList(held, MAX_HELD);
    if (checked !== undefined) status.held = checked;
  }
  if (heatStopsToday !== undefined && isCount(heatStopsToday)) {
    status.heatStopsToday = heatStopsToday;
  }
  if (usage !== undefined) {
    const checked = checkUsage(usage);
    if (checked !== undefined) status.usage = checked;
  }
  if (waiting !== undefined) {
    const checked = checkWaiting(waiting);
    if (checked !== undefined) status.waiting = checked;
  }
  if (typeof idleSince === "string" && idleSince.length > MAX_WHEN) {
    return { ok: false, problem: "the factory file has a wrong shape" };
  }
  if (idleSince !== undefined && isTime(idleSince)) {
    status.idleSince = idleSince;
  }
  if (needsYou !== undefined) {
    const checked = checkNeedsYou(needsYou);
    if (checked !== undefined) status.needsYou = checked;
  }
  if (passesAllTime !== undefined && isCount(passesAllTime)) {
    status.passesAllTime = passesAllTime;
  }

  return { ok: true, status };
}

/** Reads and checks the factory file now. Never throws and never reveals the path. */
export function readFactoryStatus(file: string | null): FactoryBody {
  if (file === null || file === "") return { on: false };
  if (!isAbsolute(file)) {
    return { on: true, problem: "the factory file path must be absolute" };
  }

  let bytes: Buffer;
  let fd: number | null = null;
  try {
    const info = lstatSync(file);
    if (info.isSymbolicLink() || !info.isFile()) {
      return { on: true, problem: "the factory file cannot be read" };
    }
    if (info.size > MAX_BYTES) {
      return { on: true, problem: "the factory file is over 256 KB" };
    }
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(fd);
    if (!opened.isFile()) {
      return { on: true, problem: "the factory file cannot be read" };
    }
    if (opened.size > MAX_BYTES) {
      return { on: true, problem: "the factory file is over 256 KB" };
    }
    bytes = readFileSync(fd);
  } catch {
    return { on: true, problem: "the factory file cannot be read" };
  } finally {
    if (fd !== null) closeSync(fd);
  }
  if (bytes.byteLength > MAX_BYTES) {
    return { on: true, problem: "the factory file is over 256 KB" };
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { on: true, problem: "the factory file is not valid JSON" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { on: true, problem: "the factory file is not valid JSON" };
  }

  const checked = checkFactoryStatus(parsed);
  if (!checked.ok) return { on: true, problem: checked.problem };
  return { on: true, status: checked.status };
}
