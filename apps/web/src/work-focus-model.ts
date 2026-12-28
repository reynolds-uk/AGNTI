// T50-07: where a notice or a Today row sends the person, and which Work card answers.
import { inFilter } from "./work-model.ts";
import type { Filter, JobRow } from "./work-model.ts";
import type { Approval } from "./work-api.ts";

export const WORK_FOCUS_APPROVAL_PARAM = "approval";
export const WORK_FOCUS_JOB_PARAM = "job";
export const WORK_FOCUS_GONE_LINE = "That one has already been answered.";

export type WorkFocus =
  | { kind: "approval"; id: string; address: string }
  | { kind: "job"; id: string; address: string };

export type WorkFocusCard =
  | { kind: "approval"; id: string; key: string }
  | { kind: "job"; id: string; key: string };

export interface WorkFocusInput {
  focus: WorkFocus | null | undefined;
  jobs: readonly JobRow[] | null | undefined;
  approvals: readonly Approval[] | null | undefined;
}

export type WorkFocusState =
  | { kind: "none"; focus: null; filter: null; card: null; line: null }
  | { kind: "waiting"; focus: WorkFocus; filter: null; card: null; line: null }
  | { kind: "target"; focus: WorkFocus; filter: Filter; card: WorkFocusCard; line: null }
  | { kind: "gone"; focus: WorkFocus; filter: null; card: null; line: string };

/** The Work address that names one waiting approval. */
export function workApprovalAddress(id: string): string {
  return `/work?${WORK_FOCUS_APPROVAL_PARAM}=${encodeURIComponent(id)}`;
}

/** The Work address that names one job. */
export function workJobAddress(id: string): string {
  return `/work?${WORK_FOCUS_JOB_PARAM}=${encodeURIComponent(id)}`;
}

/** Reads a Work focus address, or answers null for anything else. */
export function parseWorkFocus(address: unknown): WorkFocus | null {
  if (typeof address !== "string" || !address.startsWith("/work?")) return null;
  const query = address.slice("/work?".length);
  if (query === "" || query.includes("#")) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(query);
  } catch {
    return null;
  }
  if (params.size !== 1) return null;
  const param = params.has(WORK_FOCUS_APPROVAL_PARAM)
    ? WORK_FOCUS_APPROVAL_PARAM
    : params.has(WORK_FOCUS_JOB_PARAM)
      ? WORK_FOCUS_JOB_PARAM
      : null;
  if (param === null) return null;
  const values = params.getAll(param);
  if (values.length !== 1) return null;
  const id = values[0];
  if (typeof id !== "string" || id.length === 0) return null;
  return param === WORK_FOCUS_APPROVAL_PARAM
    ? { kind: "approval", id, address: workApprovalAddress(id) }
    : { kind: "job", id, address: workJobAddress(id) };
}

function recordId(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const id = (value as Record<string, unknown>).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function waitForApproval(id: string, approvals: readonly Approval[]): boolean {
  for (const entry of approvals) {
    if (recordId(entry) === id) return true;
  }
  return false;
}

function jobFor(id: string, jobs: readonly JobRow[]): JobRow | null {
  for (const entry of jobs) {
    if (recordId(entry) === id) return entry;
  }
  return null;
}

function approvalOf(jobId: string, approvals: readonly Approval[] | null | undefined): string | null {
  if (!Array.isArray(approvals)) return null;
  for (const entry of approvals) {
    if (recordId(entry) !== null && (entry as Approval).jobId === jobId) return recordId(entry);
  }
  return null;
}

function filterForJob(job: JobRow): Filter | null {
  if (inFilter(job, "running")) return "running";
  if (inFilter(job, "needs-you")) return "needs-you";
  if (inFilter(job, "finished")) return "finished";
  return null;
}

/** Picks the Work segment and the card an address asks for, or says it is already gone. */
export function workFocus(input: WorkFocusInput): WorkFocusState {
  const focus = input !== null && typeof input === "object" ? input.focus : null;
  if (focus === null || focus === undefined) {
    return { kind: "none", focus: null, filter: null, card: null, line: null };
  }

  if (focus.kind === "approval") {
    if (!Array.isArray(input.approvals)) {
      return { kind: "waiting", focus, filter: null, card: null, line: null };
    }
    if (!waitForApproval(focus.id, input.approvals)) {
      return { kind: "gone", focus, filter: null, card: null, line: WORK_FOCUS_GONE_LINE };
    }
    return {
      kind: "target",
      focus,
      filter: "needs-you",
      card: { kind: "approval", id: focus.id, key: `approval:${focus.id}` },
      line: null,
    };
  }

  if (focus.kind === "job") {
    if (!Array.isArray(input.jobs)) {
      return { kind: "waiting", focus, filter: null, card: null, line: null };
    }
    const job = jobFor(focus.id, input.jobs);
    const filter = job === null ? null : filterForJob(job);
    if (job === null || filter === null) {
      return { kind: "gone", focus, filter: null, card: null, line: WORK_FOCUS_GONE_LINE };
    }
    // A job whose question waits as an approval is shown as that approval, and nowhere else.
    const asking = filter === "needs-you" ? approvalOf(focus.id, input.approvals) : null;
    if (asking !== null) {
      return {
        kind: "target",
        focus,
        filter,
        card: { kind: "approval", id: asking, key: `approval:${asking}` },
        line: null,
      };
    }
    return {
      kind: "target",
      focus,
      filter,
      card: { kind: "job", id: focus.id, key: `job:${focus.id}` },
      line: null,
    };
  }

  return { kind: "none", focus: null, filter: null, card: null, line: null };
}

export const workFocusModel = workFocus;

/** Reads an address and picks its Work segment and card in one step. */
export function workFocusFromAddress(
  address: unknown,
  jobs: readonly JobRow[] | null | undefined,
  approvals: readonly Approval[] | null | undefined,
): WorkFocusState {
  return workFocus({ focus: parseWorkFocus(address), jobs, approvals });
}
