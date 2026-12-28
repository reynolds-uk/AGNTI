// The schedule form and the plain-language summary of a saved schedule.

import { money, ordinal } from "./dates.ts";
import type { ScheduleRow } from "./schedules-api.ts";
import { monthlyCostPence } from "../../../packages/shared/src/schedule-cost.ts";

export interface ScheduleForm {
  title: string;
  lane: string;
  ask: string;
  budget: string;
  rule: string;
}

export type ScheduleErrors = Partial<Record<"title" | "lane" | "ask" | "budget" | "rule", string>>;

export type ScheduleBody = {
  title: string;
  lane: string;
  ask: string;
  budgetPence: number;
  rule: string;
};

type Schedule =
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "weekdays"; hour: number; minute: number }
  | { kind: "every"; hours: number };

type ParseResult = { ok: true; schedule: Schedule } | { ok: false; error: string };

type PlainRecord = Record<string, unknown>;

function isRecord(value: unknown): value is PlainRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(record: PlainRecord, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

const scheduleError = 'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

function parseSchedule(text: string): ParseResult {
  if (typeof text !== "string") return { ok: false, error: scheduleError };
  const daily = /^\s*daily\s+(\d{2}):(\d{2})\s*$/i.exec(text);
  if (daily) {
    const hour = Number(daily[1]);
    const minute = Number(daily[2]);
    return hour <= 23 && minute <= 59
      ? { ok: true, schedule: { kind: "daily", hour, minute } }
      : { ok: false, error: scheduleError };
  }

  const weekdays = /^\s*weekdays\s+(\d{2}):(\d{2})\s*$/i.exec(text);
  if (weekdays) {
    const hour = Number(weekdays[1]);
    const minute = Number(weekdays[2]);
    return hour <= 23 && minute <= 59
      ? { ok: true, schedule: { kind: "weekdays", hour, minute } }
      : { ok: false, error: scheduleError };
  }

  const every = /^\s*every\s+(\d{1,2})\s*h\s*$/i.exec(text);
  if (every) {
    const hours = Number(every[1]);
    return hours >= 1 && hours <= 24
      ? { ok: true, schedule: { kind: "every", hours } }
      : { ok: false, error: scheduleError };
  }

  return { ok: false, error: scheduleError };
}

function penceFromPounds(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const pounds = Number(whole === "" ? "0" : whole);
  if (!Number.isSafeInteger(pounds) || pounds > 50) return null;
  const pence = Number(fraction.padEnd(2, "0"));
  const total = pounds * 100 + pence;
  if (total > 5000) return null;
  return total;
}

export function checkScheduleForm(f: ScheduleForm): { ok: true; body: ScheduleBody } | { ok: false; errors: ScheduleErrors } {
  const errors: ScheduleErrors = {};
  const title = f.title.trim();
  const lane = f.lane.trim();
  const ask = f.ask.trim();
  const rule = f.rule.trim();

  if (title.length === 0) errors.title = "Give it a short title.";
  else if (title.length > 120) errors.title = "Keep the title under 120 characters.";

  if (lane !== "research" && lane !== "build") errors.lane = "Choose a lane.";
  if (ask.length === 0 || ask.length > 4000) errors.ask = "Say what the job should do.";

  const budgetPence = penceFromPounds(f.budget);
  if (budgetPence === null) errors.budget = "Enter an amount from £0 to £50.";

  const parsedRule = parseSchedule(rule);
  if (!parsedRule.ok) errors.rule = parsedRule.error;

  if (Object.keys(errors).length > 0 || budgetPence === null) return { ok: false, errors };
  return { ok: true, body: { title, lane, ask, budgetPence, rule } };
}

const two = (n: number) => String(n).padStart(2, "0");

export function ruleWords(rule: string): string {
  const parsed = parseSchedule(rule);
  if (!parsed.ok) throw new Error(parsed.error);
  const schedule = parsed.schedule;
  if (schedule.kind === "daily") return `Every day at ${two(schedule.hour)}:${two(schedule.minute)}`;
  if (schedule.kind === "weekdays") return `Weekdays at ${two(schedule.hour)}:${two(schedule.minute)}`;
  return schedule.hours === 1 ? "Every hour" : `Every ${schedule.hours} hours`;
}

const ukDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function nextRunWords(nextRunAt: unknown): string {
  if (typeof nextRunAt !== "string" || nextRunAt.trim() === "") return "time not known";
  const date = new Date(nextRunAt);
  if (!Number.isFinite(date.getTime())) return "time not known";
  let weekday = "";
  let day = 0;
  let hour = "";
  let minute = "";
  try {
    for (const part of ukDay.formatToParts(date)) {
      if (part.type === "weekday") weekday = part.value;
      else if (part.type === "day") day = Number(part.value);
      else if (part.type === "hour") hour = part.value;
      else if (part.type === "minute") minute = part.value;
    }
  } catch {
    return "time not known";
  }
  if (weekday === "" || !Number.isFinite(day) || day < 1 || hour === "" || minute === "") {
    return "time not known";
  }
  return `${weekday} ${ordinal(day)}, ${hour}:${minute}`;
}

function safeRuleWords(rule: unknown): string {
  if (typeof rule !== "string") return "Rule not known";
  try {
    return ruleWords(rule);
  } catch {
    return "Rule not known";
  }
}

export function scheduleLine(
  s: { rule: string; nextRunAt: string; paused: boolean; endedAt: string | null },
  _now: Date,
): string {
  const record: PlainRecord = isRecord(s) ? s : {};
  const words = safeRuleWords(own(record, "rule"));
  const endedAt = own(record, "endedAt");
  if (endedAt !== null && endedAt !== undefined) return `${words} · ended`;
  if (own(record, "paused") === true) return `${words} · paused`;
  return `${words} · next ${nextRunWords(own(record, "nextRunAt"))}`;
}

export function costLine(rule: string, budgetPence: number, now: Date): string | null {
  if (typeof rule !== "string") return null;
  if (typeof budgetPence !== "number" || !Number.isFinite(budgetPence) || budgetPence <= 0) return null;
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  const parsed = parseSchedule(rule);
  if (!parsed.ok) return null;

  try {
    const year = Number(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
    }).format(now));
    const month = Number(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      month: "numeric",
    }).format(now));
    const monthName = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      month: "long",
    }).format(now);

    const cost = monthlyCostPence(parsed.schedule, budgetPence, year, month);
    return `Up to ${money(cost)} in ${monthName}, if every run spends its budget`;
  } catch {
    return null;
  }
}

export const SCHEDULE_PAUSED_BADGE = "Paused";
export const SCHEDULE_PAUSE_LABEL = "Pause";
export const SCHEDULE_RESUME_LABEL = "Resume";
export const SCHEDULE_END_LABEL = "End schedule";
export const SCHEDULE_SHEET_WHAT_LABEL = "What it does";
export const SCHEDULE_SHEET_RULE_LABEL = "Rule";
export const SCHEDULE_SHEET_NEXT_LABEL = "Next start";
export const SCHEDULE_END_QUESTION = "End this schedule?";
export const SCHEDULE_END_BODY = "It will not run again. It stays in the record.";
export const SCHEDULE_END_ACTION = "End";
export const SCHEDULE_END_CANCEL = "Keep";

export interface ScheduleRowView {
  title: string;
  line: string;
  paused: boolean;
  badge: string | null;
}

/** What the schedules list shows for one schedule row. Pure: bad shapes give plain words. */
export function scheduleRow(
  s: { title?: unknown; rule?: unknown; nextRunAt?: unknown; paused?: unknown; endedAt?: unknown },
  now: Date,
): ScheduleRowView {
  const record: PlainRecord = isRecord(s) ? s : {};
  const rawTitle = own(record, "title");
  const endedAt = own(record, "endedAt");
  const paused = own(record, "paused") === true && (endedAt === null || endedAt === undefined);
  return {
    title: typeof rawTitle === "string" ? rawTitle : "",
    line: scheduleLine(s as { rule: string; nextRunAt: string; paused: boolean; endedAt: string | null }, now),
    paused,
    badge: paused ? SCHEDULE_PAUSED_BADGE : null,
  };
}

export interface ScheduleSheetLine {
  label: string;
  value: string;
}

export interface ScheduleSheetState {
  kind: "ready" | "offline";
  title: string;
  lines: ScheduleSheetLine[];
  paused: boolean;
  actionLabel: string;
  endLabel: string;
  disabled: boolean;
  why: string | null;
}

export interface ScheduleSheetInput {
  online: boolean;
  now: Date;
}

/** What the opened schedule sheet shows. Offline wins and disables both actions with its reason. */
export function scheduleSheet(schedule: ScheduleRow, input: ScheduleSheetInput): ScheduleSheetState {
  const row: PlainRecord = isRecord(schedule) ? schedule : {};
  const opts: PlainRecord = isRecord(input) ? input : {};
  const online = own(opts, "online") === true;
  const rawTitle = own(row, "title");
  const rawAsk = own(row, "ask");
  const endedAt = own(row, "endedAt");
  const paused = own(row, "paused") === true && (endedAt === null || endedAt === undefined);
  const ask = typeof rawAsk === "string" && rawAsk.trim() !== "" ? rawAsk : "Not given";
  const ended = endedAt !== null && endedAt !== undefined;
  const next = ended ? "Ended" : paused ? SCHEDULE_PAUSED_BADGE : nextRunWords(own(row, "nextRunAt"));
  return {
    kind: online ? "ready" : "offline",
    title: typeof rawTitle === "string" ? rawTitle : "",
    lines: [
      { label: SCHEDULE_SHEET_WHAT_LABEL, value: ask },
      { label: SCHEDULE_SHEET_RULE_LABEL, value: safeRuleWords(own(row, "rule")) },
      { label: SCHEDULE_SHEET_NEXT_LABEL, value: next },
    ],
    paused,
    actionLabel: paused ? SCHEDULE_RESUME_LABEL : SCHEDULE_PAUSE_LABEL,
    endLabel: SCHEDULE_END_LABEL,
    disabled: !online,
    why: online ? null : SCHEDULE_OFFLINE_WHY,
  };
}

export const SCHEDULE_LOADING_LABEL = "Loading schedules";
export const SCHEDULE_ERROR_TITLE = "Couldn't load schedules";
export const SCHEDULE_ERROR_REASON = "The schedules could not be loaded.";
export const SCHEDULE_EMPTY_TITLE = "No schedules yet";
export const SCHEDULE_EMPTY_BODY = "Add one to run a job at a set time.";
export const SCHEDULE_EMPTY_ACTION = "Add a schedule";
export const SCHEDULE_EMPTY_ADD = "Add";
export const SCHEDULE_NO_ACTIVE_TITLE = "No active schedules";
export const SCHEDULE_OFFLINE_TITLE = "You're offline";
export const SCHEDULE_OFFLINE_BODY = "Schedules can't be reloaded until you're back online.";
export const SCHEDULE_OFFLINE_WHY = "You're offline";
export const SCHEDULE_RETRY_LABEL = "Try again";
export const SCHEDULE_BUSY_WHY = "Wait for the other schedule change to finish.";

export const SCHEDULE_ADD_LOADING_LABEL = "Adding the schedule";
export const SCHEDULE_ADD_ERROR_TITLE = "Couldn't add the schedule";
export const SCHEDULE_ADD_ERROR_REASON = "The schedule could not be added.";
export const SCHEDULE_ADD_OFFLINE_TITLE = "You're offline";
export const SCHEDULE_ADD_OFFLINE_BODY = "A schedule can't be added until you're back online.";
export const SCHEDULE_ADD_OFFLINE_WHY = "You're offline";

export interface ScheduleSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  schedules: ScheduleRow[] | null;
  now: Date;
}

export type ScheduleEntry = {
  schedule: ScheduleRow;
  title: string;
  line: string;
  paused: boolean;
  badge: string | null;
};

export type ScheduleSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string; action: string; count: number }
  | { kind: "one"; active: ScheduleEntry[]; ended: ScheduleEntry[]; count: number }
  | { kind: "many"; active: ScheduleEntry[]; ended: ScheduleEntry[]; count: number };

/** Which designed state the schedules section is in for any input. Offline wins over all else. */
export function scheduleSurface(input: ScheduleSurfaceInput): ScheduleSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) {
    return { kind: "error", title: SCHEDULE_ERROR_TITLE, reason: SCHEDULE_ERROR_REASON };
  }
  if (!value.online) {
    return {
      kind: "offline",
      title: SCHEDULE_OFFLINE_TITLE,
      body: SCHEDULE_OFFLINE_BODY,
      why: SCHEDULE_OFFLINE_WHY,
    };
  }
  if (value.error != null) {
    const reason =
      typeof value.error === "string" && value.error.trim() !== ""
        ? value.error
        : SCHEDULE_ERROR_REASON;
    return {
      kind: "error",
      title: SCHEDULE_ERROR_TITLE,
      reason,
    };
  }
  if (value.loading || value.schedules == null) {
    return { kind: "loading", label: SCHEDULE_LOADING_LABEL };
  }
  const rawRows = own(value, "schedules");
  if (!Array.isArray(rawRows)) {
    return { kind: "error", title: SCHEDULE_ERROR_TITLE, reason: SCHEDULE_ERROR_REASON };
  }
  const rows = rawRows.filter(isRecord);
  if (rows.length === 0) {
    return {
      kind: "empty",
      title: SCHEDULE_EMPTY_TITLE,
      body: SCHEDULE_EMPTY_BODY,
      action: SCHEDULE_EMPTY_ACTION,
      count: 0,
    };
  }
  const active: ScheduleEntry[] = [];
  const ended: ScheduleEntry[] = [];
  for (const row of rows) {
    const view = scheduleRow(
      row as unknown as { title?: unknown; rule?: unknown; nextRunAt?: unknown; paused?: unknown; endedAt?: unknown },
      value.now as Date,
    );
    const entry = {
      schedule: row as unknown as ScheduleRow,
      title: view.title,
      line: view.line,
      paused: view.paused,
      badge: view.badge,
    };
    if (own(row, "endedAt") != null) ended.push(entry);
    else active.push(entry);
  }
  const view = { active, ended, count: active.length };
  return rows.length === 1 ? { kind: "one", ...view } : { kind: "many", ...view };
}

/** What the live region says when the schedules section changes state. */
export function scheduleAnnouncement(state: ScheduleSurfaceState): string {
  if (!state || typeof state !== "object") return "";
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
    case "one":
    case "many":
      return "Schedules loaded.";
    case "error":
      return "";
  }
}

export interface ScheduleFormSurfaceInput {
  online: boolean;
  waiting: boolean;
  failure: string | null;
  form: ScheduleForm;
}

export type ScheduleFormSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string; why: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; errors: ScheduleErrors }
  | { kind: "ready"; body: ScheduleBody };

function safeForm(value: unknown): ScheduleForm {
  const form: PlainRecord = isRecord(value) ? value : {};
  const text = (field: string) => {
    const raw = own(form, field);
    return typeof raw === "string" ? raw : "";
  };
  const rawBudget = own(form, "budget");
  return {
    title: text("title"),
    lane: text("lane"),
    ask: text("ask"),
    budget: typeof rawBudget === "string" ? rawBudget : "x",
    rule: text("rule"),
  };
}

/** Which designed state the Add a schedule sheet is in for any input. Offline wins over all else. */
export function scheduleFormSurface(input: ScheduleFormSurfaceInput): ScheduleFormSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) {
    return { kind: "error", title: SCHEDULE_ADD_ERROR_TITLE, reason: SCHEDULE_ADD_ERROR_REASON };
  }
  if (!value.online) {
    return {
      kind: "offline",
      title: SCHEDULE_ADD_OFFLINE_TITLE,
      body: SCHEDULE_ADD_OFFLINE_BODY,
      why: SCHEDULE_ADD_OFFLINE_WHY,
    };
  }
  if (value.waiting) {
    return { kind: "loading", label: SCHEDULE_ADD_LOADING_LABEL, why: "Adding the schedule. Wait for it to finish." };
  }
  if (value.failure != null) {
    const reason =
      typeof value.failure === "string" && value.failure.trim() !== ""
        ? value.failure
        : SCHEDULE_ADD_ERROR_REASON;
    return { kind: "error", title: SCHEDULE_ADD_ERROR_TITLE, reason };
  }
  const checked = checkScheduleForm(safeForm(value.form));
  if (!checked.ok) return { kind: "empty", errors: checked.errors };
  return { kind: "ready", body: checked.body };
}

/** The short announcement for the Add a schedule sheet's live region when its state changes. */
export function scheduleFormAnnouncement(state: ScheduleFormSurfaceState): string {
  if (!state || typeof state !== "object") return "";
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "error":
    case "empty":
    case "ready":
      return "";
  }
}
