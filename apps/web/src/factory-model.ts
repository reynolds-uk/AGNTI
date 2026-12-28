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
  today: { passed: number; failed: number; words: string };
  groups: FactoryGroup[];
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
  return {
    updated: updatedWords(status.updatedAt, now),
    old: isOverADayOld(status.updatedAt, now),
    fresh: freshness(status.updatedAt, now),
    loop: status.loop,
    loopWords: loopWords(status.loop),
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
