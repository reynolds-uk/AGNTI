import type { Approval } from "./work-api.ts";
import { duration } from "./dates.ts";

export interface JobRow {
  id: string;
  title: string;
  lane: "research" | "build";
  status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
  spentPence: number;
  budgetPence: number;
  model: string | null;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export type Filter = "running" | "needs-you" | "finished";

export const WORK_FILTER_LABELS: Record<Filter, string> = {
  running: "Running",
  "needs-you": "Needs you",
  finished: "Finished",
};

export const WORK_GROUP_APPROVALS = "Approvals";
export const WORK_GROUP_JOBS = "Jobs that need you";

/** The three filter labels. Counts use non-breaking spaces so a label never wraps. */
export function filterOptions(total: Record<Filter, number> | null): { value: Filter; label: string }[] {
  return (["running", "needs-you", "finished"] as Filter[]).map((value) => {
    const words = WORK_FILTER_LABELS[value].replace(/ /g, "\u00a0");
    return {
      value,
      label: total === null ? words : `${words}\u00a0${Math.max(0, Math.floor(total[value] || 0))}`,
    };
  });
}

export const WORK_LOADING_LABEL = "Loading jobs";
export const WORK_ERROR_TITLE = "Couldn't load jobs";
export const WORK_EMPTY_ACTION = "New job";
export const WORK_OFFLINE_TITLE = "You're offline";
export const WORK_OFFLINE_BODY = "Jobs can't be reloaded until you're back online.";
export const WORK_OFFLINE_WHY = "You're offline";
/** Pressed in a sheet that was open before AGNTI went out of reach. */
export const WORK_NOT_SENT = "AGNTI can't be reached just now, so nothing was sent. Try again in a moment.";
export const WORK_RETRY_LABEL = "Try again";
export const WORK_ERROR_REASON = "AGNTI did not answer. Try again.";
export const WORK_BAD_DATA_REASON = "The answer from AGNTI could not be read. Try again.";

export const WORK_EMPTY: Record<Filter, { title: string; body: string }> = {
  running: {
    title: "Nothing running",
    body: "Jobs you hand to workers show here, with their time, their spend so far, and Stop.",
  },
  "needs-you": {
    title: "Nothing waits on you",
    body: "When a job asks to spend more or to send something, it waits here for your yes.",
  },
  finished: {
    title: "Nothing finished yet",
    body: "Finished jobs show here with their verdict and what they cost.",
  },
};

export interface WorkSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  jobs: JobRow[] | null;
  approvals: Approval[] | null;
  filter: Filter;
}

export type WorkSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; filter: Filter; title: string; body: string; action: string }
  | { kind: "one"; filter: Filter; rows: JobRow[]; approvals: Approval[] }
  | { kind: "many"; filter: Filter; rows: JobRow[]; approvals: Approval[] };

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numberOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isFilter(value: unknown): value is Filter {
  return value === "running" || value === "needs-you" || value === "finished";
}

function safeJob(value: unknown): JobRow | null {
  if (!isRecord(value)) return null;
  return {
    id: textOf(value.id),
    title: textOf(value.title),
    lane: value.lane === "build" ? "build" : "research",
    status: typeof value.status === "string" ? (value.status as JobRow["status"]) : ("" as JobRow["status"]),
    spentPence: numberOf(value.spentPence),
    budgetPence: numberOf(value.budgetPence),
    model: nullableText(value.model),
    lastStep: nullableText(value.lastStep),
    verdict: nullableText(value.verdict),
    createdAt: textOf(value.createdAt),
    startedAt: nullableText(value.startedAt),
    endedAt: nullableText(value.endedAt),
  };
}

function jobRows(value: unknown): JobRow[] {
  if (!Array.isArray(value)) return [];
  const rows: JobRow[] = [];
  for (const entry of value) {
    const row = safeJob(entry);
    if (row !== null) rows.push(row);
  }
  return rows;
}

function safeApproval(value: unknown): Approval | null {
  if (!isRecord(value)) return null;
  return {
    id: textOf(value.id),
    jobId: textOf(value.jobId),
    jobTitle: textOf(value.jobTitle),
    amountPence: numberOf(value.amountPence),
    reason: textOf(value.reason),
    createdAt: textOf(value.createdAt),
    expiresAt: textOf(value.expiresAt),
  };
}

function approvalRows(value: unknown): Approval[] {
  if (!Array.isArray(value)) return [];
  const rows: Approval[] = [];
  for (const entry of value) {
    const row = safeApproval(entry);
    if (row !== null) rows.push(row);
  }
  return rows;
}

/** Which designed state the Work surface is in for any input. Offline wins over all else. */
export function workSurface(input: WorkSurfaceInput): WorkSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) {
    throw new TypeError("work surface input must be an object");
  }
  if (value.online !== true) {
    return {
      kind: "offline",
      title: WORK_OFFLINE_TITLE,
      body: WORK_OFFLINE_BODY,
      why: WORK_OFFLINE_WHY,
    };
  }
  if (value.error !== null && value.error !== undefined) {
    const reason = typeof value.error === "string" && value.error.length > 0
      ? value.error
      : WORK_ERROR_REASON;
    return { kind: "error", title: WORK_ERROR_TITLE, reason };
  }
  if (
    Boolean(value.loading) ||
    value.jobs === null ||
    value.jobs === undefined ||
    value.approvals === null ||
    value.approvals === undefined
  ) {
    return { kind: "loading", label: WORK_LOADING_LABEL };
  }
  if (!Array.isArray(value.jobs) || !Array.isArray(value.approvals)) {
    return { kind: "error", title: WORK_ERROR_TITLE, reason: WORK_BAD_DATA_REASON };
  }
  const filter: Filter = isFilter(value.filter) ? value.filter : "running";
  const jobs = jobRows(value.jobs);
  const allApprovals = approvalRows(value.approvals);
  const rows = visible(filter === "needs-you" ? jobsNotAsking(jobs, allApprovals) : jobs, filter);
  const approvals = filter === "needs-you" ? allApprovals.slice() : [];
  const count = rows.length + approvals.length;
  if (count === 0) {
    const words = WORK_EMPTY[filter];
    return {
      kind: "empty",
      filter,
      title: words.title,
      body: words.body,
      action: WORK_EMPTY_ACTION,
    };
  }
  const view = { filter, rows, approvals };
  return count === 1 ? { kind: "one", ...view } : { kind: "many", ...view };
}

/** What the live region says when the Work surface changes state. Errors are alerts. */
export function workAnnouncement(state: WorkSurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value)) return "";
  switch (value.kind) {
    case "loading":
      return typeof value.label === "string" && value.label.length > 0
        ? value.label
        : WORK_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "empty":
      return typeof value.title === "string" && value.title.length > 0
        ? `${value.title}.`
        : "";
    case "one":
    case "many":
      return "Jobs loaded.";
    case "error":
      return "";
    default:
      return "";
  }
}

/** queued, running and stopping count as running; passed, failed and stopped as finished. */
export function inFilter(j: JobRow, f: Filter): boolean {
  if (!isRecord(j)) return false;
  const status = j.status;
  if (f === "running") {
    return status === "queued" || status === "running" || status === "stopping";
  }
  if (f === "finished") {
    return status === "passed" || status === "failed" || status === "stopped";
  }
  if (f === "needs-you") return status === "needs-you";
  return false;
}

function timeOf(iso: unknown, fallback: unknown): number {
  if (iso === null || iso === undefined) {
    const t = typeof fallback === "string" ? Date.parse(fallback) : Number.NaN;
    return Number.isNaN(t) ? 0 : t;
  }
  const t = typeof iso === "string" ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? 0 : t;
}

/** Running: oldest started first. Needs you: oldest first. Finished: newest ended first. */
export function visible(jobs: JobRow[], f: Filter): JobRow[] {
  const rows = jobRows(jobs).filter((j) => inFilter(j, f));
  if (f === "running") {
    return rows.sort(
      (a, b) =>
        timeOf(a.startedAt, a.createdAt) - timeOf(b.startedAt, b.createdAt) ||
        timeOf(a.createdAt, a.createdAt) - timeOf(b.createdAt, b.createdAt),
    );
  }
  if (f === "needs-you") {
    return rows.sort(
      (a, b) =>
        Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
  }
  if (f === "finished") {
    return rows.sort(
      (a, b) =>
        timeOf(b.endedAt, b.createdAt) - timeOf(a.endedAt, a.createdAt) ||
        timeOf(b.createdAt, b.createdAt) - timeOf(a.createdAt, a.createdAt),
    );
  }
  return [];
}

/** How often Work reads its list again while a job runs. */
export const WORK_WATCH_MS = 5_000;

/** Reads again every few seconds until it is stopped. Never two at once: on a slow line they would queue up, and go on long after the job. */
export function watchWork(read: () => Promise<void>, hidden: () => boolean): () => void {
  let reading = false;
  const timer = setInterval(() => {
    if (reading || hidden()) return;
    reading = true;
    const done = () => { reading = false; };
    void read().then(done, done);
  }, WORK_WATCH_MS);
  return () => clearInterval(timer);
}

export const WORK_OTHER_TITLE = "Jobs on another computer";
export const WORK_JUST_FINISHED = "Just finished";
const JUST_FINISHED_MS = 30 * 60_000;

/** What ended in the last half hour, newest first and three at most: a job being watched must not vanish as it ends. */
export function justFinished(jobs: JobRow[] | null, now: Date): JobRow[] {
  if (jobs === null || !(now instanceof Date) || Number.isNaN(now.getTime())) return [];
  return visible(jobs, "finished").filter((j) => {
    const ended = j.endedAt === null ? Number.NaN : Date.parse(j.endedAt);
    // A little into the future is still "just now": the phone's clock and the server's are not the same clock.
    return !Number.isNaN(ended) && now.getTime() - ended < JUST_FINISHED_MS && ended - now.getTime() < JUST_FINISHED_MS;
  }).slice(0, 3);
}

/** Said aloud when nothing runs any more and something has just ended. */
export function justFinishedWords(rows: JobRow[]): string {
  const [last] = rows;
  if (last === undefined) return "";
  return `${last.status === "passed" ? "Passed" : last.status === "failed" ? "Failed" : "Stopped"}: ${last.title}`;
}

export function counts(jobs: JobRow[]): Record<Filter, number> {
  const out: Record<Filter, number> = { running: 0, "needs-you": 0, finished: 0 };
  for (const j of jobRows(jobs)) {
    if (inFilter(j, "running")) out.running++;
    else if (inFilter(j, "needs-you")) out["needs-you"]++;
    else out.finished++;
  }
  return out;
}

/** The jobs whose question is not already on the list as an approval, so one job is never shown twice. */
export function jobsNotAsking(jobs: JobRow[], approvals: Approval[]): JobRow[] {
  const asking = new Set(approvalRows(approvals).map((a) => a.jobId));
  return jobRows(jobs).filter((j) => !asking.has(j.id));
}

/** Everything waiting on the owner, each once: approvals, and jobs that need the owner without one. */
export function needsYouCount(jobs: JobRow[], approvals: Approval[] = []): number {
  return counts(jobsNotAsking(jobs, approvals))["needs-you"] + approvalRows(approvals).length;
}

/** The filter Work opens on when its first load settles. */
export function openingFilter(jobs: JobRow[] | null, approvals: Approval[] | null): Filter {
  if (jobs === null || approvals === null) return "running";
  return needsYouCount(jobs, approvals) > 0 ? "needs-you" : "running";
}

/** A running card's time says what the time is. */
export function jobTimeWords(status: JobRow["status"], elapsedMs: number): string {
  const word = status === "running" ? "Running"
    : status === "stopping" ? "Stopping"
      : status === "queued" ? "Queued"
        : status === "needs-you" ? "Waiting"
          : "Finished";
  return `${word} ${duration(elapsedMs)}`;
}

/** Pence spent today (jobs whose startedAt is today in local time). */
export function spentToday(jobs: JobRow[], now: Date): number {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return 0;
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  let total = 0;
  for (const j of jobRows(jobs)) {
    if (j.startedAt === null) continue;
    const t = new Date(j.startedAt);
    if (Number.isNaN(t.getTime())) continue;
    if (t.getFullYear() === y && t.getMonth() === m && t.getDate() === d) {
      total += j.spentPence;
    }
  }
  return total;
}
