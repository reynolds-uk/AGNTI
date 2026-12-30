// T49-03: which phone notices reach the owner's phone.
// Every notice asks these rules first: its kind can be switched off, and quiet
// hours hold notices in the record's own time. An approval asked in quiet hours
// is held until they end and sent then only if it is still waiting.
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { effectiveSetting } from "../settings/store.ts";

export type NoticeKind =
  | "approval"
  | "job-finished"
  | "job-failed"
  | "brief"
  | "factory-idle"
  | "factory-needs-you";

/** The registry setting that switches each kind of notice on or off. */
export const NOTICE_SETTINGS: Record<NoticeKind, string> = {
  approval: "AGNTI_NOTICE_APPROVAL",
  "job-finished": "AGNTI_NOTICE_JOB_FINISHED",
  "job-failed": "AGNTI_NOTICE_JOB_FINISHED",
  brief: "AGNTI_NOTICE_BRIEF",
  "factory-idle": "AGNTI_NOTICE_FACTORY",
  "factory-needs-you": "AGNTI_NOTICE_FACTORY",
};

export const QUIET_HOURS_SETTING = "AGNTI_NOTICE_QUIET_HOURS";

export interface QuietHours {
  startMinutes: number;
  endMinutes: number;
}

export interface NoticeSettingsOptions {
  db?: DatabaseSync | null;
  env?: Record<string, string | undefined> | null;
}

function clockMinutes(hours: number, minutes: number): number | null {
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Reads a quiet hours choice such as "22:00-07:00" into its start and end minutes. */
export function parseQuietHours(value: string | null | undefined): QuietHours | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (text === "" || text === "none") return null;
  const match = /^(\d{1,2}):(\d{2})\s*(?:-|to)\s*(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const start = clockMinutes(Number(match[1]), Number(match[2]));
  const end = clockMinutes(Number(match[3]), Number(match[4]));
  if (start === null || end === null || start === end) return null;
  return { startMinutes: start, endMinutes: end };
}

function minutesOfDay(at: Date): number {
  return at.getHours() * 60 + at.getMinutes();
}

/** Whether the record's own clock is inside these quiet hours. */
export function inQuietHours(hours: QuietHours | null, at: Date): boolean {
  if (hours === null) return false;
  const minutes = minutesOfDay(at);
  if (hours.startMinutes < hours.endMinutes) {
    return minutes >= hours.startMinutes && minutes < hours.endMinutes;
  }
  return minutes >= hours.startMinutes || minutes < hours.endMinutes;
}

/** The moment these quiet hours next end, in the record's own time. */
export function quietHoursEnd(hours: QuietHours, at: Date): Date {
  const minuteMs = 60_000;
  // Walk real minutes from the given moment so a repeated or skipped local
  // hour is read as the record's own clock reads it.
  let time = Math.floor(at.getTime() / minuteMs) * minuteMs + minuteMs;
  const limit = at.getTime() + 49 * 60 * minuteMs;
  let wasQuiet = inQuietHours(hours, at);
  while (time <= limit) {
    const moment = new Date(time);
    const quiet = inQuietHours(hours, moment);
    if (wasQuiet && !quiet) return moment;
    wasQuiet = quiet;
    time += minuteMs;
  }
  return new Date(limit);
}

function readSetting(name: string, options: NoticeSettingsOptions): string | null {
  try {
    return effectiveSetting(name, options.db, options.env);
  } catch {
    return null;
  }
}

/** Whether one kind of notice is on; each is on by default. */
export function noticeSettingEnabled(
  kind: NoticeKind,
  options: NoticeSettingsOptions = {},
): boolean {
  const name = NOTICE_SETTINGS[kind];
  if (name === undefined) return false;
  const raw = readSetting(name, options);
  if (raw === null) return true;
  const text = raw.trim().toLowerCase();
  if (text === "false" || text === "0" || text === "off" || text === "no") return false;
  return true;
}

/** The record's quiet hours choice, or null when they are none. */
export function quietHoursSetting(options: NoticeSettingsOptions = {}): QuietHours | null {
  return parseQuietHours(readSetting(QUIET_HOURS_SETTING, options));
}

export type NoticeDecision =
  | { action: "send" }
  | { action: "skip"; reason: "off" | "quiet-hours" }
  | { action: "hold"; reason: "quiet-hours"; until: Date };

/** What the notice rules say about one notice kind at one moment. */
export function noticeDecision(
  kind: NoticeKind,
  at: Date,
  options: NoticeSettingsOptions = {},
): NoticeDecision {
  if (!noticeSettingEnabled(kind, options)) {
    return { action: "skip", reason: "off" };
  }
  const quiet = quietHoursSetting(options);
  if (!inQuietHours(quiet, at)) return { action: "send" };
  if (kind === "approval") {
    return { action: "hold", reason: "quiet-hours", until: quietHoursEnd(quiet!, at) };
  }
  return { action: "skip", reason: "quiet-hours" };
}

export type NoticeLog = (line: string) => void;

/** One log line with the notice's kind and why it was not sent, never its words. */
export function noticeNotSentLine(kind: NoticeKind, reason: string): string {
  return `notice not sent: ${kind} (${reason})`;
}

export function logNoticeNotSent(
  kind: NoticeKind,
  reason: string,
  log: NoticeLog = (line) => console.log(line),
): string {
  const line = noticeNotSentLine(kind, reason);
  log(line);
  return line;
}

export type NoticeTime = Date | string | (() => Date | string);

export interface HeldApproval {
  at: Date;
  ids: Set<string> | null;
}

export interface NoticeGateOptions extends NoticeSettingsOptions {
  now?: NoticeTime;
  log?: NoticeLog;
  schedule?: (run: () => void | Promise<void>, delayMs: number, at: Date) => unknown;
  stillWaiting?: (held: HeldApproval) => boolean | Promise<boolean>;
}

function currentTime(now?: NoticeTime): Date {
  let value: unknown;
  try {
    value = typeof now === "function" ? now() : now;
  } catch {
    value = undefined;
  }
  if (value === undefined || value === null) value = new Date();
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? new Date(ms) : new Date();
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms) : new Date();
  }
  return new Date();
}

function openRecordDb(options: NoticeSettingsOptions): DatabaseSync | null {
  const env = options.env === undefined ? process.env : options.env;
  if (env === null || typeof env !== "object") return null;
  const raw = env.AGNTI_DATA_DIR;
  const dir = typeof raw === "string" ? raw.trim() : "";
  if (dir === "") return null;
  try {
    return new DatabaseSync(join(dir, "record.sqlite"), { readOnly: true });
  } catch {
    return null;
  }
}

function waitingApprovalIds(db: DatabaseSync | null, at: Date): Set<string> | null {
  if (db === null || typeof db.prepare !== "function") return null;
  try {
    const rows = db
      .prepare("SELECT id FROM approvals WHERE state = 'waiting' AND expires_at > ? AND job_id NOT IN (SELECT id FROM jobs WHERE status IN ('stopping', 'stopped', 'passed', 'failed'))")
      .all(at.toISOString()) as { id?: unknown }[];
    const ids = new Set<string>();
    for (const row of rows) if (typeof row.id === "string") ids.add(row.id);
    return ids;
  } catch {
    return null;
  }
}

function queryWaiting(options: NoticeGateOptions, at: Date): Set<string> | null {
  const supplied = options.db !== undefined && options.db !== null ? options.db : null;
  const db = supplied ?? openRecordDb(options);
  if (db === null) return null;
  try {
    return waitingApprovalIds(db, at);
  } finally {
    if (supplied === null) {
      try {
        db.close();
      } catch {
        // A record that is already closed has no more to read.
      }
    }
  }
}

async function approvalStillWaiting(
  options: NoticeGateOptions,
  at: Date,
  heldIds: Set<string> | null,
): Promise<boolean> {
  if (typeof options.stillWaiting === "function") {
    return Boolean(await options.stillWaiting({ at, ids: heldIds }));
  }
  const current = queryWaiting(options, at);
  if (current === null) return false;
  if (heldIds === null) return current.size > 0;
  for (const id of heldIds) if (current.has(id)) return true;
  return false;
}

function defaultSchedule(run: () => void | Promise<void>, delayMs: number): void {
  const timer = setTimeout(() => {
    void Promise.resolve(run()).catch(() => {});
  }, Math.max(0, delayMs));
  const handle = timer as unknown as { unref?: () => void };
  if (typeof handle.unref === "function") handle.unref();
}

/**
 * Runs the notice rules around one send: sends now when allowed, skips and
 * logs when off or in quiet hours, and holds an approval notice until quiet
 * hours end, sending it then only if an approval it was held for still waits.
 */
export async function gateNotice(
  kind: NoticeKind,
  options: NoticeGateOptions,
  send: () => boolean | Promise<boolean>,
): Promise<boolean> {
  const opts = options ?? {};
  const log: NoticeLog = typeof opts.log === "function" ? opts.log : (line) => console.log(line);
  const at = currentTime(opts.now);
  const decision = noticeDecision(kind, at, opts);

  if (decision.action === "send") return send();
  if (decision.action === "skip") {
    logNoticeNotSent(kind, decision.reason, log);
    return false;
  }

  logNoticeNotSent(kind, decision.reason, log);
  const heldIds = queryWaiting(opts, at);
  const schedule = typeof opts.schedule === "function" ? opts.schedule : defaultSchedule;

  const retry = async (): Promise<void> => {
    const then = currentTime(opts.now);
    const again = noticeDecision(kind, then, opts);
    if (again.action === "skip") {
      logNoticeNotSent(kind, again.reason, log);
      return;
    }
    if (again.action === "hold") {
      logNoticeNotSent(kind, again.reason, log);
      arm(then, again.until);
      return;
    }
    if (!(await approvalStillWaiting(opts, then, heldIds))) {
      return;
    }
    await send();
  };

  const arm = (from: Date, until: Date): void => {
    const delayMs = Math.max(0, until.getTime() - from.getTime());
    schedule(() => retry().catch(() => {}), delayMs, until);
  };

  arm(at, decision.until);
  return false;
}
