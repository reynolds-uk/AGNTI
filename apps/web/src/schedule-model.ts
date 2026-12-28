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

const scheduleError = 'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

function parseSchedule(text: string): ParseResult {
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

function nextRunWords(nextRunAt: string): string {
  let weekday = "";
  let day = 0;
  let hour = "";
  let minute = "";
  for (const part of ukDay.formatToParts(new Date(nextRunAt))) {
    if (part.type === "weekday") weekday = part.value;
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = part.value;
    else if (part.type === "minute") minute = part.value;
  }
  return `${weekday} ${ordinal(day)}, ${hour}:${minute}`;
}

export function scheduleLine(
  s: { rule: string; nextRunAt: string; paused: boolean; endedAt: string | null },
  _now: Date,
): string {
  const words = ruleWords(s.rule);
  if (s.endedAt !== null) return `${words} · ended`;
  if (s.paused) return `${words} · paused`;
  return `${words} · next ${nextRunWords(s.nextRunAt)}`;
}

export function costLine(rule: string, budgetPence: number, now: Date): string | null {
  if (!Number.isFinite(budgetPence) || budgetPence <= 0) return null;
  const parsed = parseSchedule(rule);
  if (!parsed.ok) return null;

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
}

export const SCHEDULE_LOADING_LABEL = "Loading schedules";
export const SCHEDULE_ERROR_TITLE = "Couldn't load schedules";
export const SCHEDULE_ERROR_REASON = "The schedules could not be loaded.";
export const SCHEDULE_EMPTY_TITLE = "Nothing runs by itself yet";
export const SCHEDULE_EMPTY_BODY = "Add a schedule to run a job at a set time.";
export const SCHEDULE_EMPTY_ACTION = "Add a schedule";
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
  if (!input.online) {
    return {
      kind: "offline",
      title: SCHEDULE_OFFLINE_TITLE,
      body: SCHEDULE_OFFLINE_BODY,
      why: SCHEDULE_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return {
      kind: "error",
      title: SCHEDULE_ERROR_TITLE,
      reason: input.error.trim() === "" ? SCHEDULE_ERROR_REASON : input.error,
    };
  }
  if (input.loading || input.schedules === null) {
    return { kind: "loading", label: SCHEDULE_LOADING_LABEL };
  }
  const rows = input.schedules;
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
  for (const schedule of rows) {
    const entry = { schedule, title: schedule.title, line: scheduleLine(schedule, input.now) };
    if (schedule.endedAt === null) active.push(entry);
    else ended.push(entry);
  }
  const view = { active, ended, count: active.length };
  return rows.length === 1 ? { kind: "one", ...view } : { kind: "many", ...view };
}

/** What the live region says when the schedules section changes state. */
export function scheduleAnnouncement(state: ScheduleSurfaceState): string {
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

/** Which designed state the Add a schedule sheet is in for any input. Offline wins over all else. */
export function scheduleFormSurface(input: ScheduleFormSurfaceInput): ScheduleFormSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: SCHEDULE_ADD_OFFLINE_TITLE,
      body: SCHEDULE_ADD_OFFLINE_BODY,
      why: SCHEDULE_ADD_OFFLINE_WHY,
    };
  }
  if (input.waiting) {
    return { kind: "loading", label: SCHEDULE_ADD_LOADING_LABEL, why: "Adding the schedule. Wait for it to finish." };
  }
  if (input.failure !== null) {
    const reason = input.failure.trim() === "" ? SCHEDULE_ADD_ERROR_REASON : input.failure;
    return { kind: "error", title: SCHEDULE_ADD_ERROR_TITLE, reason };
  }
  const checked = checkScheduleForm(input.form);
  if (!checked.ok) return { kind: "empty", errors: checked.errors };
  return { kind: "ready", body: checked.body };
}

/** The short announcement for the Add a schedule sheet's live region when its state changes. */
export function scheduleFormAnnouncement(state: ScheduleFormSurfaceState): string {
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
