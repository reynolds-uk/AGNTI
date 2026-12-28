// The words and grouping for the read-only factory status shown in the account sheet.
import { shortDay, when } from "./dates.ts";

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
  const stamp = Number.isNaN(date.getTime()) ? "not known" : when(date);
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

export interface FactoryGroup {
  state: FactoryTaskState;
  title: string;
  tasks: FactoryTask[];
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

export function factoryView(status: FactoryStatus, now: Date): FactoryView {
  const fresh = freshness(status.updatedAt, now);
  const headline = `${headlineWords(status)} · ${fresh.words}`;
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
  };
}

export type FactoryDisplay =
  | { kind: "off" }
  | { kind: "problem"; problem: string; check: string }
  | { kind: "status"; view: FactoryView };

export function factoryDisplay(reply: FactoryReply, now: Date): FactoryDisplay {
  if (!reply.on) return { kind: "off" };
  if ("problem" in reply) {
    return { kind: "problem", problem: reply.problem, check: FACTORY_PROBLEM_CHECK };
  }
  return { kind: "status", view: factoryView(reply.status, now) };
}

export function factoryEntryLine(reply: FactoryReply | null): string | null {
  if (reply === null || !reply.on) return null;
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

/** Which designed state the read-only "Being built" sheet is in for any input. */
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
  if (!reply.on) return { kind: "off", words: FACTORY_OFF_WORDS };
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
