// T22-07: reads the factory status file the desk copies onto the Record machine.
// Read-only: this module never writes the file and never returns its path or content on error.
import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";

const MAX_BYTES = 256 * 1024;
const MAX_TASKS = 200;
const MAX_TITLE = 120;

const LOOPS = new Set(["running", "paused", "stopped"]);
const STATES = new Set(["waiting", "running", "passed", "failed", "held"]);

export type FactoryLoop = "running" | "paused" | "stopped";
export type FactoryTaskState = "waiting" | "running" | "passed" | "failed" | "held";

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

/** Checks a parsed factory status value and keeps only the fields the route reports. */
export function checkFactoryStatus(
  value: unknown,
): { ok: true; status: FactoryStatus } | { ok: false; problem: string } {
  if (!isObject(value)) return { ok: false, problem: "the factory file has a wrong shape" };

  const { updatedAt, loop, today, tasks } = value;
  if (typeof updatedAt !== "string" || updatedAt.trim() === "" || Number.isNaN(Date.parse(updatedAt))) {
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
  try {
    const info = statSync(file);
    if (!info.isFile()) return { on: true, problem: "the factory file cannot be read" };
    if (info.size > MAX_BYTES) {
      return { on: true, problem: "the factory file is over 256 KB" };
    }
    bytes = readFileSync(file);
  } catch {
    return { on: true, problem: "the factory file cannot be read" };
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
