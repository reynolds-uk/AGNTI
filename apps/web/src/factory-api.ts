// Reads the read-only factory status from the Record machine.
import { signedOut } from "./signed-out.ts";
import type {
  FactoryLoop,
  FactoryReply,
  FactoryStatus,
  FactoryTask,
  FactoryTaskState,
} from "./factory-model.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type { FactoryLoop, FactoryReply, FactoryStatus, FactoryTask, FactoryTaskState } from "./factory-model.ts";

const UNREADABLE = "The reply could not be read.";
const MAX_TASKS = 200;
const MAX_TITLE = 120;
const LOOPS = new Set<FactoryLoop>(["running", "paused", "stopped"]);
const STATES = new Set<FactoryTaskState>(["waiting", "running", "passed", "failed", "held"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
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

function isStatus(value: unknown): value is FactoryStatus {
  return (
    isRecord(value) &&
    typeof value.updatedAt === "string" &&
    isLoop(value.loop) &&
    isRecord(value.today) &&
    isCount(value.today.passed) &&
    isCount(value.today.failed) &&
    isTaskList(value.tasks)
  );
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

export async function getFactory(fetchFn: FetchLike = fetch): Promise<FactoryReply> {
  const res = await fetchFn("/api/factory", { method: "GET", credentials: "same-origin" });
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
    if (isStatus(data.status)) {
      const s = data.status;
      const tasks: FactoryTask[] = [];
      for (const task of s.tasks) {
        tasks.push({ id: task.id, title: task.title, state: task.state });
      }
      return {
        on: true,
        status: {
          updatedAt: s.updatedAt,
          loop: s.loop,
          today: { passed: s.today.passed, failed: s.today.failed },
          tasks,
        },
      };
    }
  } catch {
    throw new Error(UNREADABLE);
  }
  throw new Error(UNREADABLE);
}
