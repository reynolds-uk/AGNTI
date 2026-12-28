// T22-07: reads the factory status file the desk copies onto the Record machine.
// Read-only: this module never writes the file and never returns its path or content on error.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

export const MAX_BYTES = 256 * 1024;
export const MAX_TASKS = 200;
export const MAX_TITLE = 120;

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/i;

export type FactoryLoop = "running" | "paused" | "stopped";
export type FactoryTaskState = "waiting" | "running" | "passed" | "failed" | "held";

export const FACTORY_LOOPS: readonly FactoryLoop[] = ["running", "paused", "stopped"];
export const FACTORY_TASK_STATES: readonly FactoryTaskState[] = [
  "waiting",
  "running",
  "passed",
  "failed",
  "held",
];

const LOOPS = new Set<string>(FACTORY_LOOPS);
const STATES = new Set<string>(FACTORY_TASK_STATES);

export interface FactoryTask {
  id: string;
  title: string;
  state: FactoryTaskState;
}

export interface FactoryStatus {
  updatedAt: string;
  loop: FactoryLoop;
  today: { passed: number; failed: number };
  tasks: FactoryTask[];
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

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "") return false;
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
    if (typeof id !== "string" || id.trim() === "") {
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

  return {
    ok: true,
    status: {
      updatedAt,
      loop: loop as FactoryLoop,
      today: { passed: today.passed, failed: today.failed },
      tasks: keptTasks,
    },
  };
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
