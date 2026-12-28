import { clock, duration, money } from "./dates.ts";
import { STEPS_EMPTY_ACTION, STEPS_EMPTY_BODY, STEPS_EMPTY_TITLE, stepLines } from "./job-steps-model.ts";
import type { Step, StepLine } from "./job-steps-model.ts";

export interface JobApproval {
  id: string;
  jobId: string;
  kind: "spend";
  amountPence: number;
  reason: string;
  state: "waiting" | "approved" | "declined" | "expired";
  createdAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredHow: string | null;
}

export interface JobDetailInput {
  title: string;
  status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
  lastStep: string | null;
  spentPence: number;
  budgetPence: number;
  startedAt: string | null;
  endedAt: string | null;
  approvals?: JobApproval[];
}

export interface JobDetail {
  title: string;
  state: string;
  lines: string[];
  approvalLines: string[];
  canStop: boolean;
  canRedirect: boolean;
  spentShare: number;
}

const STATES: Record<JobDetailInput["status"], string> = {
  queued: "Waiting to start",
  running: "Working",
  "needs-you": "Needs you",
  stopping: "Stopping",
  passed: "Passed",
  failed: "Failed",
  stopped: "Stopped",
};

function parseTime(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function approvalLine(a: JobApproval): string {
  const amount = money(a.amountPence);
  switch (a.state) {
    case "waiting":
      return `${amount} asked at ${clock(new Date(parseTime(a.createdAt)))} · waiting until ${clock(new Date(parseTime(a.expiresAt)))}`;
    case "approved": {
      const at = clock(new Date(parseTime(a.answeredAt ?? a.createdAt)));
      const how = a.answeredHow === "passkey" ? " with Face ID" : "";
      return `${amount} approved${how} at ${at}`;
    }
    case "declined":
      return `${amount} declined at ${clock(new Date(parseTime(a.answeredAt ?? a.createdAt)))}`;
    case "expired":
      return `${amount} ran out of time at ${clock(new Date(parseTime(a.expiresAt)))}`;
  }
}

export function jobDetail(j: JobDetailInput, now: Date): JobDetail {
  const lines: string[] = [];

  if (j.status === "running" && j.lastStep) {
    lines.push(`Now: ${j.lastStep}`);
  }

  if (j.startedAt !== null) {
    const started = parseTime(j.startedAt);
    if (j.endedAt !== null) {
      lines.push(`Took ${duration(parseTime(j.endedAt) - started)}`);
    } else {
      lines.push(`Running for ${duration(now.getTime() - started)}`);
    }
  }

  lines.push(`Spent ${money(j.spentPence)} of ${money(j.budgetPence)}`);

  const share = j.budgetPence <= 0 ? 0 : j.spentPence / j.budgetPence;
  const spentShare = Math.min(1, Math.max(0, share));

  const approvalLines = [...(j.approvals ?? [])]
    .sort((a, b) => parseTime(a.createdAt) - parseTime(b.createdAt))
    .map(approvalLine);

  return {
    title: j.title,
    state: STATES[j.status],
    lines,
    approvalLines,
    canStop: j.status === "queued" || j.status === "running" || j.status === "needs-you",
    canRedirect: j.status === "running",
    spentShare,
  };
}

export const JOB_DETAIL_LOADING_LABEL = "Loading steps";
export const JOB_DETAIL_ERROR_TITLE = "Couldn't load the steps";
export const JOB_DETAIL_ERROR_REASON = "The job's steps and approvals did not load.";
export const JOB_DETAIL_EMPTY_TITLE = STEPS_EMPTY_TITLE;
export const JOB_DETAIL_EMPTY_BODY = STEPS_EMPTY_BODY;
export const JOB_DETAIL_EMPTY_ACTION = STEPS_EMPTY_ACTION;
export const JOB_DETAIL_OFFLINE_TITLE = "You're offline";
export const JOB_DETAIL_OFFLINE_BODY = "Steps and approvals can't be loaded until you're back online.";
export const JOB_DETAIL_OFFLINE_WHY = "You're offline";
export const JOB_DETAIL_RETRY_LABEL = "Try again";
export const JOB_DETAIL_SEND_OFFLINE_BODY = "The instruction can't be sent until you're back online.";
export const JOB_DETAIL_SENT_WHY = "The instruction was sent";
export const JOB_DETAIL_STOPPING_WHY = "The job is stopping";

export interface JobDetailSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  job: JobDetailInput;
  approvals: JobApproval[] | null;
  steps: Step[] | null;
  now: Date;
}

export type JobDetailSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string; detail: JobDetail }
  | { kind: "loading"; label: string; detail: JobDetail }
  | { kind: "error"; title: string; reason: string; detail: JobDetail }
  | { kind: "empty"; title: string; body: string; action: string; detail: JobDetail }
  | { kind: "one"; detail: JobDetail; approvals: string[]; steps: StepLine[] }
  | { kind: "many"; detail: JobDetail; approvals: string[]; steps: StepLine[] };

/** Which designed state a job's detail sheet is in for any input. Offline wins over all else. */
export function jobDetailSurface(input: JobDetailSurfaceInput): JobDetailSurfaceState {
  const base = jobDetail(input.job, input.now);
  if (!input.online) {
    return {
      kind: "offline",
      title: JOB_DETAIL_OFFLINE_TITLE,
      body: JOB_DETAIL_OFFLINE_BODY,
      why: JOB_DETAIL_OFFLINE_WHY,
      detail: base,
    };
  }
  if (input.error !== null) {
    return {
      kind: "error",
      title: JOB_DETAIL_ERROR_TITLE,
      reason: input.error.length > 0 ? input.error : JOB_DETAIL_ERROR_REASON,
      detail: base,
    };
  }
  if (input.loading || input.approvals === null || input.steps === null) {
    return { kind: "loading", label: JOB_DETAIL_LOADING_LABEL, detail: base };
  }
  const detail = jobDetail({ ...input.job, approvals: input.approvals }, input.now);
  const steps = stepLines(input.steps, input.now);
  const approvals = detail.approvalLines;
  const count = steps.length + approvals.length;
  if (count === 0) {
    return {
      kind: "empty",
      title: JOB_DETAIL_EMPTY_TITLE,
      body: JOB_DETAIL_EMPTY_BODY,
      action: JOB_DETAIL_EMPTY_ACTION,
      detail,
    };
  }
  return count === 1
    ? { kind: "one", detail, approvals, steps }
    : { kind: "many", detail, approvals, steps };
}

/** What the live region says when the job detail sheet changes state. Errors are alerts. */
export function jobDetailAnnouncement(state: JobDetailSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Steps loaded.";
    case "error":
      return "";
  }
}
