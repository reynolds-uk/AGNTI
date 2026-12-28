// Checks that a factory status reply from the server has the shape the screen expects.
import type {
  FactoryInboxTask,
  FactoryLoop,
  FactoryQueue,
  FactoryRecent,
  FactoryRunning,
  FactoryStatus,
  FactoryTask,
  FactoryTaskState,
  FactoryTaskSummary,
  FactoryUsage,
} from "./factory-model.ts";
import { parseIdleSince, parseNeedsYou } from "./factory-needs-model.ts";
import { parseWaiting } from "./factory-waiting-model.ts";

const MAX_TASKS = 200;
const MAX_TITLE = 120;
export const MAX_ID = 160;
const MAX_RUNNING = 16;
const MAX_QUEUE = 50;
const MAX_RECENT = 30;
const MAX_REASON = 160;
const MAX_HELD = 200;
const MAX_WHEN = 40;
const MAX_SECONDS = 30 * 24 * 60 * 60;
const LOOPS = new Set<FactoryLoop>(["running", "paused", "stopped"]);
const STATES = new Set<FactoryTaskState>(["waiting", "running", "passed", "failed", "held"]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max;
}

export function isShortText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

export function isPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

export function isSeconds(value: unknown): value is number {
  return isCount(value) && value <= MAX_SECONDS;
}

export function isLoop(value: unknown): value is FactoryLoop {
  return typeof value === "string" && LOOPS.has(value as FactoryLoop);
}

export function isState(value: unknown): value is FactoryTaskState {
  return typeof value === "string" && STATES.has(value as FactoryTaskState);
}

export function isTask(value: unknown): value is FactoryTask {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || value.id.trim() === "") return false;
  if (typeof value.title !== "string" || value.title.length > MAX_TITLE) return false;
  return isState(value.state);
}

export function isTaskList(value: unknown): value is FactoryTask[] {
  if (!Array.isArray(value) || value.length > MAX_TASKS) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!isTask(value[index])) return false;
  }
  return true;
}

export function checkSummary(value: unknown): FactoryTaskSummary | null {
  if (!isRecord(value)) return null;
  if (!isText(value.id, MAX_ID)) return null;
  if (!isShortText(value.title, MAX_TITLE)) return null;
  return { id: value.id, title: value.title };
}

export function checkSummaryList(value: unknown, max: number): FactoryTaskSummary[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const kept: FactoryTaskSummary[] = [];
  for (const item of value) {
    const summary = checkSummary(item);
    if (summary === null) return null;
    kept.push(summary);
  }
  return kept;
}

export function checkRunning(value: unknown): FactoryRunning[] | null {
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

export function checkQueue(value: unknown): FactoryQueue | null {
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

export function checkRecent(value: unknown): FactoryRecent[] | null {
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

export function checkUsage(value: unknown): FactoryUsage | null {
  if (!isRecord(value)) return null;
  if (!isPercent(value.week) || !isPercent(value.month)) return null;
  return { week: value.week, month: value.month };
}

export function parseStatus(value: unknown): FactoryStatus | null {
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

export function checkInboxTask(value: unknown): FactoryInboxTask | null {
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
