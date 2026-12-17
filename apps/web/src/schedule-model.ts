// The schedule form and the plain-language summary of a saved schedule.

import { money, ordinal } from "./dates.ts";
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
