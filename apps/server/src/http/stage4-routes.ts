import type { DatabaseSync } from "node:sqlite";
import { ApprovalStore } from "../jobs/approvals.ts";
import { JobStore } from "../jobs/jobs.ts";
import { ScheduleStore } from "../jobs/schedules.ts";
import { StepStore } from "../jobs/steps.ts";
import { jobDetail } from "./job-routes.ts";
import { workersBody } from "./profiles-routes.ts";
import { rulesBody } from "./rules-routes.ts";
import {
  addSchedule,
  endSchedule,
  listSchedules,
  pauseSchedule,
} from "./schedule-routes.ts";
import { briefBody, todayBody } from "./today-routes.ts";

export interface Stage4Deps {
  db: DatabaseSync;
  jobs: JobStore;
  approvals: ApprovalStore;
  steps: StepStore;
  schedules: ScheduleStore;
  rulesFile: string | null;
  workersDir: string | null;
}

type Response = { status: number; body: object };

const JOB_PATH = /^\/api\/jobs\/([^/]+)$/;
const SCHEDULE_PATH = /^\/api\/schedules\/([^/]+)\/(pause|end)$/;

function fail(status: number, error: string): Response {
  return { status, body: { error } };
}

function decode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export function stage4Route(
  d: Stage4Deps,
  method: string,
  path: string,
  body: unknown,
  now: Date,
): Response | null {
  if (path === "/api/today") {
    if (method !== "GET") return fail(405, "method not allowed");
    return todayBody(d.db, now);
  }
  if (path === "/api/brief") {
    if (method !== "GET") return fail(405, "method not allowed");
    return briefBody(d.db, now);
  }
  if (path === "/api/schedules") {
    if (method === "GET") return listSchedules(d.schedules);
    if (method === "POST") return addSchedule(d.schedules, body);
    return fail(405, "method not allowed");
  }
  if (path === "/api/rules") {
    if (method !== "GET") return fail(405, "method not allowed");
    return rulesBody(d.rulesFile);
  }
  if (path === "/api/workers") {
    if (method !== "GET") return fail(405, "method not allowed");
    return workersBody(d.workersDir);
  }

  const job = JOB_PATH.exec(path);
  if (job) {
    const id = decode(job[1]);
    if (id === null) return fail(400, "bad path");
    if (method !== "GET") return fail(405, "method not allowed");
    return jobDetail(d, id);
  }

  const schedule = SCHEDULE_PATH.exec(path);
  if (schedule) {
    const id = decode(schedule[1]);
    if (id === null) return fail(400, "bad path");
    if (method !== "POST") return fail(405, "method not allowed");
    if (schedule[2] === "pause") return pauseSchedule(d.schedules, id, body);
    return endSchedule(d.schedules, id);
  }

  return null;
}
