// The words and grouping for the factory status shown in the account sheet.
import { duration, shortDay, when } from "./dates.ts";

export type FactoryLoop = "running" | "paused" | "stopped";
export type FactoryTaskState = "waiting" | "running" | "passed" | "failed" | "held";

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

export interface FactoryUsage {
  week: number;
  month: number;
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
  passesAllTime?: number;
}

export interface FactoryInboxTask {
  name: string;
  title: string;
  writtenAt: string;
  held: boolean;
}

export type FactoryInboxReply =
  | { kind: "ok"; tasks: FactoryInboxTask[] }
  | { kind: "unset" }
  | { kind: "unavailable" };

export type FactoryReply =
  | { on: false }
  | { on: true; status: FactoryStatus }
  | { on: true; problem: string };

const STATE_ORDER: FactoryTaskState[] = ["running", "waiting", "failed", "held", "passed"];

const STATE_TITLES: Record<FactoryTaskState, string> = {
  running: "Running",
  waiting: "Waiting",
  failed: "Failed",
  held: "Held",
  passed: "Passed",
};

const LOOP_WORDS: Record<FactoryLoop, string> = {
  running: "The loop is running",
  paused: "The loop is paused",
  stopped: "The loop is stopped",
};

export const FACTORY_PROBLEM_CHECK =
  "Check AGNTI_FACTORY_FILE on the Record machine: it should be an absolute path to a readable factory status file under 256 KB, holding valid JSON.";

export const NOT_AVAILABLE_YET = "Not available yet";
export const MISSING_DETAILS_WORDS = "Some details are not in the factory's status file yet.";
export const GROUP_LIMIT = 8;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const JUST_NOW_MS = 2 * MINUTE_MS;
const STALE_AFTER_MS = 60 * MINUTE_MS;
const FUTURE_ALLOWED_MS = 5 * MINUTE_MS;

export function loopWords(loop: FactoryLoop): string {
  return LOOP_WORDS[loop];
}

export function isOverADayOld(updatedAt: string, now: Date): boolean {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return false;
  return now.getTime() - updated > DAY_MS;
}

export function updatedWords(updatedAt: string, now: Date): string {
  const date = new Date(updatedAt);
  if (typeof updatedAt !== "string" || Number.isNaN(date.getTime())) return "Last updated not known";
  const stamp = when(date);
  const line = `Last updated ${stamp}`;
  return isOverADayOld(updatedAt, now) ? `${line} · over a day old` : line;
}

export function todayWords(today: { passed: number; failed: number }): string {
  return `Today: ${today.passed} passed, ${today.failed} failed`;
}

export interface FactoryFreshness {
  words: string;
  warning: boolean;
}

/** How fresh the copied-in factory status file is, worked out at the given moment. */
export function freshness(updatedAt: string | null | undefined, now: Date): FactoryFreshness {
  if (typeof updatedAt !== "string" || updatedAt.trim() === "") {
    return { words: "Updated time unknown", warning: true };
  }
  const nowMs = now instanceof Date ? now.getTime() : Number.NaN;
  if (Number.isNaN(nowMs)) {
    return { words: "Updated time unknown", warning: true };
  }
  const date = new Date(updatedAt);
  const updated = date.getTime();
  if (Number.isNaN(updated)) {
    return { words: "Updated time unknown", warning: true };
  }
  const age = nowMs - updated;
  if (age < -FUTURE_ALLOWED_MS) {
    return { words: "Updated time unknown", warning: true };
  }
  const elapsed = Math.max(0, age);
  let line: string;
  if (elapsed < JUST_NOW_MS) {
    line = "Updated just now";
  } else if (elapsed < STALE_AFTER_MS) {
    line = `Updated ${Math.floor(elapsed / MINUTE_MS)} minutes ago`;
  } else if (elapsed < DAY_MS) {
    const hours = Math.floor(elapsed / HOUR_MS);
    line = `Updated ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  } else {
    line = `Updated on ${shortDay(date, now)}`;
  }
  if (elapsed > STALE_AFTER_MS) {
    return { words: `${line}. This may be out of date.`, warning: true };
  }
  return { words: line, warning: false };
}

/** One sentence on how the factory is doing, in plain words and true counts. */
export function doingWords(status: FactoryStatus): string {
  const running = status.running !== undefined
    ? status.running.length
    : status.tasks.filter((task) => task.state === "running").length;
  const waiting = status.queue !== undefined
    ? status.queue.tasks.length + status.queue.rest
    : status.tasks.filter((task) => task.state === "waiting").length;
  const passed = status.passesAllTime !== undefined
    ? status.passesAllTime
    : status.tasks.filter((task) => task.state === "passed").length;
  if (status.loop === "stopped") return "Stopped.";
  if (status.loop === "paused") {
    if (running === 0 && waiting === 0) return "Paused: nothing is waiting.";
    return `Paused: ${running} running, ${waiting} waiting, ${passed} passed.`;
  }
  if (running === 0 && waiting === 0) return "Idle: nothing is waiting.";
  return `Working: ${running} running, ${waiting} waiting, ${passed} passed.`;
}

export interface FactoryGroup {
  state: FactoryTaskState;
  title: string;
  tasks: FactoryTask[];
}

export interface FactoryRunningRow {
  lane: number;
  task: string;
  title: string;
  seconds: number;
  duration: string;
}

export interface FactoryWaitingRow {
  id: string;
  title: string;
}

export interface FactoryRecentRow {
  task: string;
  title: string;
  passed: boolean;
  when: string;
  reason?: string;
}

export interface FactoryHeldRow {
  id: string;
  title: string;
}

export interface FactoryView {
  updated: string;
  old: boolean;
  fresh: FactoryFreshness;
  loop: FactoryLoop;
  loopWords: string;
  headline: string;
  firstLine: string;
  summary: string;
  today: { passed: number; failed: number; words: string };
  groups: FactoryGroup[];
  doing: string;
  passedAllTime: number | null;
  running: FactoryRunningRow[] | null;
  waiting: { tasks: FactoryWaitingRow[]; rest: number } | null;
  recent: FactoryRecentRow[] | null;
  held: FactoryHeldRow[] | null;
  usage: FactoryUsage | null;
  heatStopsToday: number | null;
  usageLine: string;
}

/** Whether the loop is working and which task it is on. */
export function headlineWords(status: FactoryStatus): string {
  const running = status.tasks.filter((task) => task.state === "running");
  const waiting = status.tasks.filter((task) => task.state === "waiting");
  const onTask = running.length > 1
    ? `${running[0].title} and ${running.length - 1} more`
    : running[0]?.title;
  if (status.loop === "running") {
    if (onTask) return `The loop is running on ${onTask}`;
    if (waiting.length > 0) return `The loop is running, next: ${waiting[0].title}`;
    return "The loop is running on no task";
  }
  if (status.loop === "paused") {
    return onTask ? `The loop is paused on ${onTask}` : "The loop is paused";
  }
  return onTask ? `The loop is stopped on ${onTask}` : "The loop is stopped";
}

export function taskGroups(tasks: FactoryTask[]): FactoryGroup[] {
  const groups: FactoryGroup[] = [];
  for (const state of STATE_ORDER) {
    const inState = tasks.filter((task) => task.state === state);
    if (inState.length === 0) continue;
    groups.push({ state, title: STATE_TITLES[state], tasks: inState });
  }
  return groups;
}

function readableWhen(text: string): string {
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return text.trim();
  return when(new Date(ms));
}

function newestFirst(items: FactoryRecent[]): FactoryRecent[] {
  const kept = items.map((item, index) => ({ item, index, time: Date.parse(item.when) }));
  kept.sort((a, b) => {
    const aOk = !Number.isNaN(a.time);
    const bOk = !Number.isNaN(b.time);
    if (aOk && bOk && a.time !== b.time) return b.time - a.time;
    if (aOk !== bOk) return aOk ? -1 : 1;
    return b.index - a.index;
  });
  return kept.map((entry) => entry.item);
}

export function usageWords(usage: FactoryUsage | undefined, heatStopsToday: number | undefined): string {
  if (usage === undefined && heatStopsToday === undefined) return "";
  const usagePart = usage !== undefined
    ? `Usage this week ${usage.week}%, this month ${usage.month}%`
    : `Usage: ${NOT_AVAILABLE_YET}`;
  const heatPart = heatStopsToday !== undefined
    ? `Heat stops today: ${heatStopsToday}`
    : `Heat stops: ${NOT_AVAILABLE_YET}`;
  return `${usagePart} · ${heatPart}`;
}

export type FactoryPart = "running" | "waiting" | "recent" | "held" | "usage";

export interface FactoryParts {
  parts: FactoryPart[];
  missing: boolean;
}

/** Which parts of the status the sheet draws, and whether any status field is missing. */
export function factoryParts(view: FactoryView, sentWaiting = 0, sentHeld = 0): FactoryParts {
  const parts: FactoryPart[] = [];
  if (view.running !== null) parts.push("running");
  if (view.waiting !== null || sentWaiting > 0) parts.push("waiting");
  if (view.recent !== null) parts.push("recent");
  if (view.held !== null || sentHeld > 0) parts.push("held");
  if (view.usage !== null || view.heatStopsToday !== null) parts.push("usage");
  const missing = view.running === null
    || view.waiting === null
    || view.recent === null
    || view.held === null
    || view.usage === null
    || view.heatStopsToday === null;
  return { parts, missing };
}

export function factoryView(status: FactoryStatus, now: Date): FactoryView {
  const fresh = freshness(status.updatedAt, now);
  const headline = `${headlineWords(status)} · ${fresh.words}`;
  const titles = new Map(status.tasks.filter((task) => task.title.trim() !== "").map((task) => [task.id, task.title]));
  const running = status.running === undefined
    ? null
    : status.running.map((lane) => ({
        lane: lane.lane,
        task: lane.task,
        title: titles.get(lane.task) ?? lane.task,
        seconds: lane.seconds,
        duration: duration(lane.seconds * 1000),
      }));
  const waiting = status.queue === undefined
    ? null
    : {
        tasks: status.queue.tasks.map((task) => ({
          id: task.id,
          title: task.title.trim() === "" ? task.id : task.title,
        })),
        rest: status.queue.rest,
      };
  const recent = status.recent === undefined
    ? null
    : newestFirst(status.recent).map((item) => {
        const row: FactoryRecentRow = {
          task: item.task,
          title: titles.get(item.task) ?? item.task,
          passed: item.passed,
          when: readableWhen(item.when),
        };
        if (!item.passed) row.reason = item.reason?.trim() ? item.reason.trim() : "No reason given";
        return row;
      });
  const held = status.held === undefined
    ? null
    : status.held.map((task) => ({ id: task.id, title: task.title.trim() === "" ? task.id : task.title }));
  const usage = status.usage ?? null;
  const heatStopsToday = status.heatStopsToday ?? null;
  return {
    updated: updatedWords(status.updatedAt, now),
    old: isOverADayOld(status.updatedAt, now),
    fresh,
    loop: status.loop,
    loopWords: loopWords(status.loop),
    headline,
    firstLine: headline,
    summary: headline,
    today: {
      passed: status.today.passed,
      failed: status.today.failed,
      words: todayWords(status.today),
    },
    groups: taskGroups(status.tasks),
    doing: doingWords(status),
    passedAllTime: status.passesAllTime ?? null,
    running,
    waiting,
    recent,
    held,
    usage,
    heatStopsToday,
    usageLine: usageWords(status.usage, status.heatStopsToday),
  };
}

export type FactoryDisplay =
  | { kind: "off" }
  | { kind: "problem"; problem: string; check: string }
  | { kind: "status"; view: FactoryView };

export function factoryDisplay(reply: FactoryReply, now: Date): FactoryDisplay {
  if (reply.on !== true) return { kind: "off" };
  if ("problem" in reply) {
    return { kind: "problem", problem: reply.problem, check: FACTORY_PROBLEM_CHECK };
  }
  return { kind: "status", view: factoryView(reply.status, now) };
}

export function factoryEntryLine(reply: FactoryReply | null): string | null {
  if (reply === null || reply.on !== true) return null;
  if ("problem" in reply) return "There is a problem with the factory file";
  return loopWords(reply.status.loop);
}

export const FACTORY_LOADING_LABEL = "Loading what's being built";
export const FACTORY_ERROR_TITLE = "Couldn't load what's being built";
export const FACTORY_EMPTY_TITLE = "No tasks yet";
export const FACTORY_EMPTY_BODY = "The status file does not list any tasks yet.";
export const FACTORY_OFFLINE_TITLE = "You're offline";
export const FACTORY_OFFLINE_BODY = "What's being built can't be reloaded until you're back online.";
export const FACTORY_OFFLINE_WHY = "You're offline";
export const FACTORY_OFF_WORDS = "The factory is off.";
export const FACTORY_RELOAD_LABEL = "Reload";

export interface FactorySurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  reply: FactoryReply | null;
  now: Date;
}

export type FactorySurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "off"; words: string }
  | { kind: "problem"; problem: string; check: string }
  | { kind: "empty"; view: FactoryView; title: string; body: string }
  | { kind: "one"; view: FactoryView }
  | { kind: "many"; view: FactoryView };

/** Which designed state the sheet is in for any input. */
export function factorySurface(input: FactorySurfaceInput): FactorySurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: FACTORY_OFFLINE_TITLE,
      body: FACTORY_OFFLINE_BODY,
      why: FACTORY_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return { kind: "error", title: FACTORY_ERROR_TITLE, reason: input.error };
  }
  if (input.loading || input.reply === null) {
    return { kind: "loading", label: FACTORY_LOADING_LABEL };
  }
  const reply = input.reply;
  if (reply.on !== true) return { kind: "off", words: FACTORY_OFF_WORDS };
  if ("problem" in reply) {
    return { kind: "problem", problem: reply.problem, check: FACTORY_PROBLEM_CHECK };
  }
  const view = factoryView(reply.status, input.now);
  const count = reply.status.tasks.length;
  if (count === 0) {
    return { kind: "empty", view, title: FACTORY_EMPTY_TITLE, body: FACTORY_EMPTY_BODY };
  }
  if (count === 1) return { kind: "one", view };
  return { kind: "many", view };
}

/** The short announcement for the sheet's live region when its state changes. */
export function surfaceAnnouncement(state: FactorySurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "off":
      return state.words;
    case "empty":
    case "one":
    case "many":
      return "What's being built loaded.";
    case "error":
    case "problem":
      return "";
  }
}

/** The TA id a task file name carries, or null when the name is not a task file. */
export function inboxTaskId(name: string): string | null {
  const match = /^TA-(\d{4})(\d{2})(\d{2})-(\d{3})-[a-z0-9][a-z0-9-]*\.md$/.exec(name);
  if (match === null) return null;
  const day = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.getUTCDate() !== Number(match[3])) return null;
  return `TA-${match[1]}${match[2]}${match[3]}-${match[4]}`;
}

function knownTaskIds(status: FactoryStatus): Set<string> {
  const ids = new Set<string>();
  for (const task of status.tasks) ids.add(task.id);
  for (const task of status.queue?.tasks ?? []) ids.add(task.id);
  for (const lane of status.running ?? []) ids.add(lane.task);
  for (const item of status.recent ?? []) ids.add(item.task);
  for (const task of status.held ?? []) ids.add(task.id);
  return ids;
}

/** Whether the status already knows the task file, so it has been collected. */
export function inboxTaskKnown(status: FactoryStatus, task: FactoryInboxTask): boolean {
  const id = inboxTaskId(task.name);
  return id !== null && knownTaskIds(status).has(id);
}

/** Inbox tasks still waiting to be collected and not already shown by the status. */
export function sentWaitingTasks(status: FactoryStatus, tasks: readonly FactoryInboxTask[]): FactoryInboxTask[] {
  return tasks.filter((task) => !task.held && !inboxTaskKnown(status, task));
}

/** Held inbox tasks that the status does not already list. */
export function sentHeldTasks(status: FactoryStatus, tasks: readonly FactoryInboxTask[]): FactoryInboxTask[] {
  return tasks.filter((task) => task.held && !inboxTaskKnown(status, task));
}

/** The first GROUP_LIMIT rows, or all rows when show all is chosen. */
export function visibleRows<T>(items: readonly T[], showAll: boolean): T[] {
  return showAll ? [...items] : items.slice(0, GROUP_LIMIT);
}
