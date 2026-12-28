// Schedules as request handlers: plain functions that return a status and a body.
import { ScheduleStore } from "../jobs/schedules.ts";
import type { Schedule } from "../jobs/schedules.ts";

type Response = { status: number; body: object };

const ALLOWED_KEYS = new Set(["title", "lane", "ask", "budgetPence", "rule"]);
const DIGITS = /^\d+$/;
export const MAX_SCHEDULES = 50;
export const MAX_BUDGET_PENCE = 5000;

function fail(status: number, error: string): Response {
  return { status, body: { error } };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function findActive(s: ScheduleStore, id: string) {
  if (!DIGITS.test(id)) return null;
  const schedule = s.get(Number(id));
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
  return { status: 200, body: { schedules: [...s.list(), ...endedSchedules(s)] } };
}

export function addSchedule(s: ScheduleStore, body: unknown): Response {
  const input = asRecord(body);
  if (!input) return fail(400, "the request must be an object");
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) return fail(400, `unexpected field: ${key}`);
  }

  const { title, lane, ask, budgetPence, rule } = input;
  if (typeof title !== "string") return fail(400, "title must be text");
  const cleanTitle = title.trim();
  if (cleanTitle.length < 1 || cleanTitle.length > 120) {
    return fail(400, "title must be between 1 and 120 characters");
  }
  if (/[\r\n]/.test(cleanTitle)) return fail(400, "title must be one line");
  if (lane !== "research" && lane !== "build") {
    return fail(400, "lane must be research or build");
  }
  if (typeof ask !== "string") return fail(400, "ask must be text");
  const cleanAsk = ask.trim();
  if (cleanAsk.length < 1 || cleanAsk.length > 4000) {
    return fail(400, "ask must be between 1 and 4000 characters");
  }
  if (typeof budgetPence !== "number" || !Number.isInteger(budgetPence)) {
    return fail(400, "budget must be a whole number of pence");
  }
  if (budgetPence < 0 || budgetPence > MAX_BUDGET_PENCE) {
    return fail(400, "budget must be between 0 and 5000 pence");
  }
  if (typeof rule !== "string") return fail(400, "rule must be text");

  if (s.list().length >= MAX_SCHEDULES) {
    return fail(409, "You have 50 schedules. End one before adding another.");
  }

  let schedule;
  try {
    schedule = s.add({ title: cleanTitle, lane, ask: cleanAsk, budgetPence, rule });
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : String(error));
  }
  return { status: 201, body: { schedule } };
}

export function pauseSchedule(s: ScheduleStore, id: string, body: unknown): Response {
  const input = asRecord(body);
  if (!input) return fail(400, "the request must be an object");
  const keys = Object.keys(input);
  if (keys.length !== 1 || keys[0] !== "paused") {
    return fail(400, "the request must have only paused");
  }
  if (typeof input.paused !== "boolean") {
    return fail(400, "paused must be true or false");
  }

  const schedule = findActive(s, id);
  if (!schedule) return fail(404, "no such schedule");

  let updated;
  try {
    updated = s.pause(schedule.id, input.paused);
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
