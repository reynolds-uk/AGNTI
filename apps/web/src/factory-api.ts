// Reads the factory status from the Record machine and queues, holds or releases tasks.
import { signedOut } from "./signed-out.ts";
import type { FactoryInboxReply, FactoryInboxTask, FactoryReply } from "./factory-model.ts";
import type { FactoryTaskBody } from "./factory-task-model.ts";
import type { ReviewMark } from "./change-review-model.ts";
import { parseFactoryMarks } from "./factory-waiting-model.ts";
import type { FactoryWaitingMark } from "./factory-waiting-model.ts";
import { FACTORY_NAME, parseFactoriesReply } from "./factories-model.ts";
import type { FactoriesReply } from "./factories-model.ts";
import { checkFactoryChange, checkKeptMark } from "./factory-change-check.ts";
import type { FactoryChangeReply, FactoryMarkReply } from "./factory-change-check.ts";
import { checkInboxTask, isRecord, parseStatus } from "./factory-status-check.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type { FactoryLoop, FactoryReply, FactoryStatus, FactoryTask, FactoryTaskState } from "./factory-model.ts";
export type { FactoryInboxReply, FactoryInboxTask } from "./factory-model.ts";
export type { FactoriesReply, FactoryListEntry } from "./factories-model.ts";
export type { FactoryChangeReply, FactoryMarkReply };

const UNREADABLE = "The reply could not be read.";
const INBOX_UNSET = "The factory inbox is not set up.";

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
