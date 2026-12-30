// The counts on the frame's tabs and the words drawn in their badges.
import { needsYouCount } from "./work-model.ts";
import type { JobRow } from "./work-model.ts";
import type { Approval } from "./work-api.ts";
import type { Tab } from "./frame-model.ts";
import { dayThere } from "./day-there.ts";

/** The largest count a frame badge shows before it reads as over the limit. */
export const FRAME_BADGE_LIMIT = 9;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return !Array.isArray(value);
  } catch {
    return false;
  }
}

function readField(value: unknown, key: string): unknown {
  if (!isRecord(value)) return undefined;
  try {
    if (!Object.hasOwn(value, key)) return undefined;
    return value[key];
  } catch {
    return undefined;
  }
}

export type FrameTabCounts = Partial<Record<Tab, number>>;
export type FrameCounts = FrameTabCounts;
export type TabCounts = FrameTabCounts;

/** What Today and Work already fetch: either a Today reply or both screens' loaded data. */
export interface FrameCountsInput {
  approvals?: readonly unknown[] | null;
  needsYou?: readonly unknown[] | null;
  jobs?: readonly unknown[] | null;
  stuck?: readonly unknown[] | null;
  commitments?: readonly unknown[] | null;
  today?: unknown;
  work?: unknown;
  now?: Date;
}

export function usableDate(value: unknown): Date | null {
  try {
    if (value instanceof Date) {
      const ms = Date.prototype.getTime.call(value);
      return Number.isFinite(ms) ? new Date(ms) : null;
    }
  } catch {
    // A proxy or a throwing object is not a date.
  }
  return null;
}

export function countOf(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.floor(value));
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return 0;
}

export function recordCount(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  let count = 0;
  for (const entry of value) {
    if (isRecord(entry)) count += 1;
  }
  return count;
}

export function arrayField(value: unknown, key: string): unknown[] | null {
  const field = readField(value, key);
  return Array.isArray(field) ? field : null;
}

export function parseDueKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) return null;
  return value;
}

export function dayKey(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function dueCount(value: unknown, now: Date): number | null {
  if (!Array.isArray(value)) return null;
  const today = dayKey(now);
  let count = 0;
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const due = parseDueKey(readField(entry, "due"));
    if (due !== null && due <= today) count += 1;
  }
  return count;
}

/**
 * The optional counts on the frame's tabs, read from what Today and Work already fetch.
 * Work counts waiting approvals and jobs that need the owner; Today counts promises due
 * today or overdue. Zero and missing data leave a tab without a count.
 */
export function frameCounts(input: unknown, ...args: unknown[]): FrameTabCounts {
  const root = isRecord(input) ? input : {};
  let todaySource: Record<string, unknown> | null = null;
  let workSource: Record<string, unknown> | null = null;
  let now: Date | null = null;
  const arrayArgs: unknown[][] = [];

  const wrappedToday = readField(root, "today");
  if (isRecord(wrappedToday)) todaySource = wrappedToday;
  const wrappedWork = readField(root, "work");
  if (isRecord(wrappedWork)) workSource = wrappedWork;
  const rootNow = usableDate(readField(root, "now"));
  if (rootNow !== null) now = rootNow;
  if (todaySource !== null) {
    const innerNow = usableDate(readField(todaySource, "now"));
    if (innerNow !== null && now === null) now = innerNow;
  }

  for (const arg of args) {
    const date = usableDate(arg);
    if (date !== null) {
      if (now === null) now = date;
      continue;
    }
    if (Array.isArray(arg)) {
      arrayArgs.push(arg);
      continue;
    }
    if (!isRecord(arg)) continue;
    const argNow = usableDate(readField(arg, "now"));
    if (argNow !== null && now === null) now = argNow;
    const hasToday = Array.isArray(readField(arg, "commitments"));
    const hasWork = Array.isArray(readField(arg, "jobs"))
      || Array.isArray(readField(arg, "needsYou"))
      || Array.isArray(readField(arg, "approvals"))
      || Array.isArray(readField(arg, "stuck"));
    if (hasToday && todaySource === null) todaySource = arg;
    if (hasWork && workSource === null) workSource = arg;
  }

  if (todaySource === null) todaySource = root;
  if (workSource === null) workSource = root;

  // Accept callers that pass jobs and approvals as separate array arguments.
  if (arrayArgs.length > 0) {
    let jobs = arrayField(workSource, "jobs");
    let approvals = arrayField(workSource, "approvals");
    for (const list of arrayArgs) {
      const first = list.find((entry) => isRecord(entry)) as Record<string, unknown> | undefined;
      const looksApproval = first !== undefined
        && (readField(first, "jobId") !== undefined || readField(first, "amountPence") !== undefined);
      const looksJob = first !== undefined
        && (readField(first, "status") !== undefined || readField(first, "lane") !== undefined);
      if (looksApproval) approvals = list;
      else if (looksJob) jobs = list;
    }
    const combined: Record<string, unknown> = {};
    if (jobs !== null) combined.jobs = jobs;
    if (approvals !== null) combined.approvals = approvals;
    workSource = combined;
  }

  const when = now ?? new Date();
  const out: FrameTabCounts = {};

  const commitments = arrayField(todaySource, "commitments");
  const due = dueCount(commitments, dayThere(when, readField(todaySource, "zone")));
  if (due !== null && due > 0) out.today = due;

  const jobList = arrayField(workSource, "jobs");
  const approvalList = arrayField(workSource, "approvals")
    ?? arrayField(todaySource, "approvals")
    ?? arrayField(root, "approvals");
  let waiting: number | null = null;
  if (jobList !== null) {
    const approvals = (approvalList ?? []) as Approval[];
    waiting = needsYouCount(jobList as JobRow[], approvals);
  } else {
    const needsYou = arrayField(workSource, "needsYou") ?? arrayField(todaySource, "needsYou");
    if (needsYou !== null) {
      // Today lists a job that asks for a yes in both lists, so the longer list is the number of things waiting.
      waiting = Math.max(recordCount(needsYou) ?? 0, recordCount(approvalList) ?? 0);
    } else {
      const stuck = arrayField(workSource, "stuck") ?? arrayField(todaySource, "stuck");
      if (stuck !== null) {
        waiting = (recordCount(stuck) ?? 0) + (recordCount(approvalList) ?? 0);
      } else if (approvalList !== null) {
        waiting = recordCount(approvalList) ?? 0;
      }
    }
  }
  if (waiting !== null && waiting > 0) out.work = waiting;

  return out;
}

/** Aliases with the same answer for callers that name the counts from the tabs or the nav. */
export const tabCounts = frameCounts;
export const navCounts = frameCounts;
export const countsForTabs = frameCounts;
export const countsForFrame = frameCounts;
export const frameTabCounts = frameCounts;
export const countsFromTodayAndWork = frameCounts;
export const frameBadges = frameCounts;
export const tabBadges = frameCounts;

/** The badge words for a count: null for zero, "1" to "9", and "9+" over nine. */
export function frameBadgeText(count: unknown): string | null {
  const n = countOf(count);
  if (n <= 0) return null;
  return n > FRAME_BADGE_LIMIT ? `${FRAME_BADGE_LIMIT}+` : String(n);
}

export const frameCountBadge = frameBadgeText;
export const countBadge = frameBadgeText;
export const badgeForCount = frameBadgeText;
export const frameCountText = frameBadgeText;
export type FrameTabCount = number;

export function readCounts(value: unknown): FrameTabCounts {
  const out: FrameTabCounts = {};
  if (!isRecord(value)) return out;
  for (const tab of ["today", "chat", "projects", "work"] as const) {
    const count = countOf(readField(value, tab));
    if (count > 0) out[tab] = count;
  }
  return out;
}
