import type { DatabaseSync } from "node:sqlite";
import { briefDay, briefDue } from "../brief/brief-due.ts";
import { briefFromRecordWithModel } from "../brief/from-record.ts";
import type { Brief, BriefModel } from "../brief/morning.ts";
import type { BriefPush } from "../notify/brief-push.ts";
import { sendBriefPush } from "../notify/brief-push.ts";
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

export interface MorningBriefState {
  madeDay: string | null;
  madeAt: string | null;
  brief: Brief | null;
  usedModel: boolean;
  sentAt: string | null;
}

export function newMorningBriefState(): MorningBriefState {
  return { madeDay: null, madeAt: null, brief: null, usedModel: false, sentAt: null };
}

export interface MorningBriefDeps {
  db: DatabaseSync;
  now: Date | string | (() => Date | string);
  model?: BriefModel | null;
  push?: BriefPush | null;
  atHour?: number;
  /** The time zone the brief hour is read in. Default: this computer's own. */
  tz?: string;
  state?: MorningBriefState;
}

export interface MorningBriefRun {
  due: boolean;
  sent: boolean;
  brief: Brief | null;
  usedModel: boolean;
  madeAt: string | null;
}

const morningStates = new WeakMap<object, MorningBriefState>();

function morningStateFor(d: MorningBriefDeps): MorningBriefState | null {
  if (d.state !== undefined && d.state !== null && typeof d.state === "object") {
    return d.state;
  }
  if (d.db === null || typeof d.db !== "object") return null;
  let state = morningStates.get(d.db);
  if (state === undefined) {
    state = newMorningBriefState();
    morningStates.set(d.db, state);
  }
  return state;
}

function readMorningTime(now: MorningBriefDeps["now"]): Date | null {
  let value: unknown;
  try {
    value = typeof now === "function" ? now() : now;
  } catch {
    return null;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  return null;
}

/**
 * One tick of the morning brief: before the brief hour nothing happens; at the hour
 * the brief is made once for that morning (with the model when it answers) and one
 * notice is sent. Asking again the same morning returns the same cached brief.
 */
export async function runMorningBrief(d: MorningBriefDeps): Promise<MorningBriefRun> {
  const empty: MorningBriefRun = {
    due: false,
    sent: false,
    brief: null,
    usedModel: false,
    madeAt: null,
  };
  if (d === null || typeof d !== "object") return empty;
  const state = morningStateFor(d);
  if (state === null) return empty;
  const now = readMorningTime(d.now);
  if (now === null) return empty;

  const tz = d.tz;
  const atHour = d.atHour ?? 7;
  const today = briefDay(now, tz);
  const due = briefDue(state.sentAt, now, atHour, tz);

  if (!due) {
    if (today !== null && state.madeDay === today && state.brief !== null) {
      return {
        due: false,
        sent: false,
        brief: state.brief,
        usedModel: state.usedModel,
        madeAt: state.madeAt,
      };
    }
    return empty;
  }

  if (today === null || state.madeDay !== today || state.brief === null) {
    const made = await briefFromRecordWithModel(d.db, now, d.model ?? null);
    state.madeDay = today;
    state.madeAt = made.madeAt;
    state.brief = made.brief;
    state.usedModel = made.usedModel;
  }
  if (state.brief === null) return empty;

  const sent = await sendBriefPush(d.push, state.brief);
  if (sent) state.sentAt = now.toISOString();
  return {
    due: true,
    sent,
    brief: state.brief,
    usedModel: state.usedModel,
    madeAt: state.madeAt,
  };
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

function route(
  d: Stage4Deps,
  method: string,
  path: string,
  body: unknown,
  now: Date,
): Response | null {
  if (typeof path !== "string") return null;
  const cut = path.search(/[?#]/);
  const routePath = cut === -1 ? path : path.slice(0, cut);

  if (routePath === "/api/today") {
    if (method !== "GET") return fail(405, "method not allowed");
    return todayBody(d.db, now);
  }
  if (routePath === "/api/brief") {
    if (method !== "GET") return fail(405, "method not allowed");
    return briefBody(d.db, now);
  }
  if (routePath === "/api/schedules") {
    if (method === "GET") return listSchedules(d.schedules);
    if (method === "POST") return addSchedule(d.schedules, body);
    return fail(405, "method not allowed");
  }
  if (routePath === "/api/rules") {
    if (method !== "GET") return fail(405, "method not allowed");
    return rulesBody(d.rulesFile);
  }
  if (routePath === "/api/workers") {
    if (method !== "GET") return fail(405, "method not allowed");
    return workersBody(d.workersDir);
  }

  const job = JOB_PATH.exec(routePath);
  if (job) {
    const id = decode(job[1]);
    if (id === null) return fail(400, "bad path");
    if (method !== "GET") return fail(405, "method not allowed");
    return jobDetail(d, id);
  }

  const schedule = SCHEDULE_PATH.exec(routePath);
  if (schedule) {
    const id = decode(schedule[1]);
    if (id === null) return fail(400, "bad path");
    if (method !== "POST") return fail(405, "method not allowed");
    if (schedule[2] === "pause") return pauseSchedule(d.schedules, id, body);
    return endSchedule(d.schedules, id);
  }

  return null;
}

export function stage4Route(
  d: Stage4Deps,
  method: string,
  path: string,
  body: unknown,
  now: Date,
): Response | null {
  try {
    return route(d, method, path, body, now);
  } catch {
    return fail(500, "the record cannot be read");
  }
}
