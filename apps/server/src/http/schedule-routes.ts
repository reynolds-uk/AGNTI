// Schedules as request handlers: plain functions that return a status and a body.
import { ScheduleStore } from "../jobs/schedules.ts";
import type { Schedule } from "../jobs/schedules.ts";
import { fromDb } from "../record/db-words.ts";
import { withoutNull } from "../record/record.ts";
import { parseSchedule } from "../../../../packages/shared/src/schedule.ts";

type Response = { status: number; body: object };

const ALLOWED_KEYS = new Set(["title", "lane", "ask", "budgetPence", "rule"]);
const DIGITS = /^(0|[1-9]\d*)$/;
export const MAX_SCHEDULES = 50;
export const MAX_BUDGET_PENCE = 5000;

function fail(status: number, error: string): Response {
  return { status, body: { error } };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null) return null;
  try {
    if (Array.isArray(value)) return null;
  } catch {
    return null;
  }
  return value as Record<string, unknown>;
}

function ownKeys(record: Record<string, unknown>): string[] | null {
  try {
    return Object.keys(record);
  } catch {
    return null;
  }
}

function own(record: Record<string, unknown>, key: string): unknown {
  try {
    if (!Object.prototype.hasOwnProperty.call(record, key)) return undefined;
    return record[key];
  } catch {
    return undefined;
  }
}

function characters(text: string): number {
  return Array.from(text).length;
}

function errorText(error: unknown, fallback: string): string {
  try {
    if (error instanceof Error && typeof error.message === "string" && error.message.length > 0) {
      return error.message;
    }
    if (typeof error === "string" && error.length > 0) return error;
  } catch {
    // A hostile thrown value still gets the plain fallback.
  }
  return fallback;
}

function findActive(s: ScheduleStore, id: string) {
  if (typeof id !== "string" || !DIGITS.test(id)) return null;
  const numeric = Number(id);
  if (!Number.isSafeInteger(numeric)) return null;
  let schedule: Schedule | null;
  try {
    schedule = s.get(numeric);
  } catch {
    return null;
  }
  if (!schedule || schedule.endedAt !== null) return null;
  return schedule;
}

function endedSchedules(s: ScheduleStore): Schedule[] {
  const rows = s.database
    .prepare("SELECT id FROM schedules WHERE ended_at IS NOT NULL ORDER BY ended_at DESC, id DESC")
    .all() as { id: number }[];
  const ended: Schedule[] = [];
  for (const row of rows) {
    const schedule = s.get(Number(row.id));
    if (schedule) ended.push(schedule);
  }
  return ended;
}

export function listSchedules(s: ScheduleStore): Response {
  try {
    return { status: 200, body: { schedules: [...s.list(), ...endedSchedules(s)] } };
  } catch {
    return fail(500, "the schedules cannot be read");
  }
}

export function addSchedule(s: ScheduleStore, body: unknown): Response {
  const input = asRecord(body);
  if (!input) return fail(400, "the request must be an object");
  const keys = ownKeys(input);
  if (!keys) return fail(400, "the request must be an object");
  for (const key of keys) {
    if (!ALLOWED_KEYS.has(key)) return fail(400, `unexpected field: ${key}`);
  }

  const title = own(input, "title");
  const lane = own(input, "lane");
  const ask = own(input, "ask");
  const budgetPence = own(input, "budgetPence");
  const rawRule = own(input, "rule");
  if (typeof title !== "string") return fail(400, "title must be text");
  const cleanTitle = withoutNull(title).trim();
  const titleLength = characters(cleanTitle);
  if (titleLength < 1 || titleLength > 120) {
    return fail(400, "title must be between 1 and 120 characters");
  }
  if (/[\r\n]/.test(cleanTitle)) return fail(400, "title must be one line");
  if (lane !== "research" && lane !== "build") {
    return fail(400, "lane must be research or build");
  }
  if (typeof ask !== "string") return fail(400, "ask must be text");
  const cleanAsk = withoutNull(ask).trim();
  const askLength = characters(cleanAsk);
  if (askLength < 1 || askLength > 4000) {
    return fail(400, "ask must be between 1 and 4000 characters");
  }
  if (typeof budgetPence !== "number" || !Number.isInteger(budgetPence)) {
    return fail(400, "budget must be a whole number of pence");
  }
  if (budgetPence < 0 || budgetPence > MAX_BUDGET_PENCE) {
    return fail(400, "budget must be between 0 and 5000 pence");
  }
  if (typeof rawRule !== "string") return fail(400, "rule must be text");
  const rule = rawRule.trim();
  // The table keeps a rule of 40 characters. A longer one is one with a lot of space in it.
  const parsedRule = parseSchedule(rule.length > 40 ? "" : rule);
  if (!parsedRule.ok) return fail(400, parsedRule.error);

  let active;
  try {
    active = s.list();
  } catch {
    return fail(500, "the schedules cannot be read");
  }
  if (active.length >= MAX_SCHEDULES) {
    return fail(409, "You have 50 schedules. End one before adding another.");
  }

  let schedule;
  try {
    schedule = s.add({ title: cleanTitle, lane, ask: cleanAsk, budgetPence, rule });
  } catch (error) {
    if (fromDb(error)) throw error;
    return fail(400, errorText(error, "the schedule could not be saved"));
  }
  return { status: 201, body: { schedule } };
}

export function pauseSchedule(s: ScheduleStore, id: string, body: unknown): Response {
  const input = asRecord(body);
  if (!input) return fail(400, "the request must be an object");
  const keys = ownKeys(input);
  if (!keys) return fail(400, "the request must be an object");
  if (keys.length !== 1 || keys[0] !== "paused") {
    return fail(400, "the request must have only paused");
  }
  const paused = own(input, "paused");
  if (typeof paused !== "boolean") {
    return fail(400, "paused must be true or false");
  }

  const schedule = findActive(s, id);
  if (!schedule) return fail(404, "no such schedule");

  let updated;
  try {
    updated = s.pause(schedule.id, paused);
  } catch {
    return fail(404, "no such schedule");
  }
  return { status: 200, body: { schedule: updated } };
}

export function endSchedule(s: ScheduleStore, id: string): Response {
  const schedule = findActive(s, id);
  if (!schedule) return fail(404, "no such schedule");

  let ended;
  try {
    ended = s.end(schedule.id);
  } catch {
    return fail(404, "no such schedule");
  }
  return { status: 200, body: { schedule: ended } };
}
