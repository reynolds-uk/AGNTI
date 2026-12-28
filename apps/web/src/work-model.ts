import type { Approval } from "./work-api.ts";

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

export const WORK_LOADING_LABEL = "Loading jobs";
export const WORK_ERROR_TITLE = "Couldn't load jobs";
export const WORK_EMPTY_ACTION = "New job";
export const WORK_OFFLINE_TITLE = "You're offline";
export const WORK_OFFLINE_BODY = "Jobs can't be reloaded until you're back online.";
export const WORK_OFFLINE_WHY = "You're offline";
export const WORK_RETRY_LABEL = "Try again";

export const WORK_EMPTY: Record<Filter, { title: string; body: string }> = {
  running: {
    title: "Nothing running",
    body: "Jobs you hand to agents show here, with their time, their spend so far, and Stop.",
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

/** Which designed state the Work surface is in for any input. Offline wins over all else. */
export function workSurface(input: WorkSurfaceInput): WorkSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: WORK_OFFLINE_TITLE,
      body: WORK_OFFLINE_BODY,
      why: WORK_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return { kind: "error", title: WORK_ERROR_TITLE, reason: input.error };
  }
  if (input.loading || input.jobs === null || input.approvals === null) {
    return { kind: "loading", label: WORK_LOADING_LABEL };
  }
  const rows = visible(input.jobs, input.filter);
  const approvals = input.filter === "needs-you" ? input.approvals.slice() : [];
  const count = rows.length + approvals.length;
  if (count === 0) {
    const words = WORK_EMPTY[input.filter];
    return {
      kind: "empty",
      filter: input.filter,
      title: words.title,
      body: words.body,
      action: WORK_EMPTY_ACTION,
    };
  }
  const view = { filter: input.filter, rows, approvals };
  return count === 1 ? { kind: "one", ...view } : { kind: "many", ...view };
}

/** What the live region says when the Work surface changes state. Errors are alerts. */
export function workAnnouncement(state: WorkSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Jobs loaded.";
    case "error":
      return "";
  }
}

/** queued, running and stopping count as running; passed, failed and stopped as finished. */
export function inFilter(j: JobRow, f: Filter): boolean {
  if (f === "running") {
    return j.status === "queued" || j.status === "running" || j.status === "stopping";
  }
  if (f === "finished") {
    return j.status === "passed" || j.status === "failed" || j.status === "stopped";
  }
  return j.status === "needs-you";
}

function timeOf(iso: string | null, fallback: string): number {
  const t = Date.parse(iso ?? fallback);
  return Number.isNaN(t) ? 0 : t;
}

/** Running: oldest started first. Needs you: oldest first. Finished: newest ended first. */
export function visible(jobs: JobRow[], f: Filter): JobRow[] {
  const rows = jobs.filter((j) => inFilter(j, f));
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
  return rows.sort(
    (a, b) =>
      timeOf(b.endedAt, b.createdAt) - timeOf(a.endedAt, a.createdAt) ||
      timeOf(b.createdAt, b.createdAt) - timeOf(a.createdAt, a.createdAt),
  );
}

export function counts(jobs: JobRow[]): Record<Filter, number> {
  const out: Record<Filter, number> = { running: 0, "needs-you": 0, finished: 0 };
  for (const j of jobs) {
    if (inFilter(j, "running")) out.running++;
    else if (inFilter(j, "needs-you")) out["needs-you"]++;
    else out.finished++;
  }
  return out;
}

/** Pence spent today (jobs whose startedAt is today in local time). */
export function spentToday(jobs: JobRow[], now: Date): number {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  let total = 0;
  for (const j of jobs) {
    if (j.startedAt === null) continue;
    const t = new Date(j.startedAt);
    if (t.getFullYear() === y && t.getMonth() === m && t.getDate() === d) {
      total += j.spentPence;
    }
  }
  return total;
}
