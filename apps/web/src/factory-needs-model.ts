// The factory's optional idleSince and needsYou fields: their checks, the lead
// sentence and the rows for the **Needs you** group at the top of the sheet.
import { when } from "./dates.ts";
import { countWords } from "./count-words.ts";
import type { FactoryReply, FactoryStatus } from "./factory-model.ts";

export const MAX_NEEDS_YOU = 30;
export const MAX_NEEDS_YOU_TASK = 120;
export const NEEDS_ROW_LIMIT = 10;

export const FACTORY_NEED_REASONS = [
  "failed-every-try",
  "refused-when-joined",
  "stopped-by-the-time-limit",
  "held",
] as const;

export type FactoryNeedReason = (typeof FACTORY_NEED_REASONS)[number];

export interface FactoryNeed {
  task: string;
  reason: FactoryNeedReason;
  at: string;
}

export interface FactoryNeedRow {
  task: string;
  reason: string;
  when: string;
}

export interface FactoryNeedsView {
  lead: string;
  rows: FactoryNeedRow[];
}

declare module "./factory-model.ts" {
  interface FactoryStatus {
    idleSince?: string;
    needsYou?: FactoryNeed[];
  }
}

const NEED_REASONS = new Set<string>(FACTORY_NEED_REASONS);
const PLAIN_TASK_NAME = /^[A-Za-z0-9._-]{1,120}$/;
const CLOCK_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/i;

const REASON_WORDS: Record<FactoryNeedReason, string> = {
  "failed-every-try": "Failed every try",
  "refused-when-joined": "Did not fit with the others",
  "stopped-by-the-time-limit": "Ran out of time",
  held: "Held",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

/** The optional idleSince field when it is a readable time, else null. */
export function parseIdleSince(value: unknown): string | null {
  return isTime(value) ? value : null;
}

/** The optional needsYou field: malformed entries are dropped, a bad list is null. */
export function parseNeedsYou(value: unknown): FactoryNeed[] | null {
  if (!Array.isArray(value) || value.length > MAX_NEEDS_YOU) return null;
  const kept: FactoryNeed[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)) continue;
    const { task, reason, at } = item;
    if (typeof task !== "string" || !PLAIN_TASK_NAME.test(task)) continue;
    if (task === "." || task === "..") continue;
    if (typeof reason !== "string" || !NEED_REASONS.has(reason)) continue;
    if (!isTime(at)) continue;
    if (seen.has(task)) continue;
    seen.add(task);
    kept.push({ task, reason: reason as FactoryNeedReason, at });
  }
  return kept;
}

export const checkIdleSince = parseIdleSince;
export const checkNeedsYou = parseNeedsYou;

export function needReasonWords(reason: FactoryNeedReason): string {
  return REASON_WORDS[reason];
}

export const reasonWords = needReasonWords;

function readableWhen(at: string): string {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return at.trim();
  return when(new Date(ms));
}

function cleanCount(count: number): number {
  return Number.isInteger(count) && count > 0 ? count : 0;
}

function taskCountWords(count: number): string {
  return countWords(count, "task", "tasks");
}

/** One sentence for the tasks that will not run again by themselves. */
export function needsYouWords(count: number): string {
  const safe = cleanCount(count);
  const itself = safe === 1 ? "itself" : "themselves";
  return `${taskCountWords(safe)} will not run again by ${itself}.`;
}

/** The shorter count Today shows in its one quiet Factory row. */
export function needsYouTodayWords(count: number): string {
  const safe = cleanCount(count);
  const verb = safe === 1 ? "needs" : "need";
  return `${taskCountWords(safe)} ${verb} you`;
}

/** The readable time a factory has been idle since, shared by the sheet and Today. */
export function idleSinceTime(idleSince: string): string {
  return readableWhen(idleSince);
}

/** One sentence for a factory that is idle and has nothing needing a person. */
export function idleSinceWords(idleSince: string): string {
  return `Idle since ${idleSinceTime(idleSince)}. Nothing is waiting.`;
}

/** The quiet detail under Today's row when the factory is idle. */
export function idleSinceDetail(idleSince: string): string {
  return `Since ${idleSinceTime(idleSince)}`;
}

export const FACTORY_OUT_OF_WORK_WORDS = "The factory has run out of work";

export const idleWords = idleSinceWords;

/** The lead sentence and rows for the status's optional fields, or null when absent. */
export function needsView(status: FactoryStatus): FactoryNeedsView | null {
  if (!isRecord(status)) return null;
  const idleSince = parseIdleSince(status.idleSince);
  const needs = parseNeedsYou(status.needsYou) ?? [];
  const rows: FactoryNeedRow[] = needs.map((need) => ({
    task: need.task,
    reason: needReasonWords(need.reason),
    when: readableWhen(need.at),
  }));
  if (rows.length > 0) {
    return { lead: needsYouWords(rows.length), rows };
  }
  if (idleSince !== null) {
    return { lead: idleSinceWords(idleSince), rows };
  }
  return null;
}

/** The needs view carried by a factory reply, or null when it has neither field. */
export function needsFromReply(reply: FactoryReply | null): FactoryNeedsView | null {
  if (reply === null || reply.on !== true || !("status" in reply)) return null;
  return needsView(reply.status);
}

export const needsYouFromReply = needsFromReply;
