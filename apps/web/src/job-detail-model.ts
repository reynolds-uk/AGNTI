import { capitalFirst } from "./capital-first.ts";
import { clock, money, shortDay } from "./dates.ts";
import { durationWords } from "./duration-words.ts";
import { STEPS_EMPTY_ACTION, STEPS_EMPTY_BODY, STEPS_EMPTY_TITLE, stepLines } from "./job-steps-model.ts";
import type { Step, StepLine } from "./job-steps-model.ts";
import type { GivenNote } from "./job-notes-model.ts";
import type { ResultSource } from "./result-model.ts";
import { leftOutLine, plainReasons, plainVerdict } from "./verdict-words.ts";
import { queuedWorkshopLine } from "./workshop-model.ts";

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
  lane?: string;
  status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
  lastStep: string | null;
  spentPence: number;
  budgetPence: number;
  startedAt: string | null;
  endedAt: string | null;
  worker?: string | null;
  model?: string | null;
  approvals?: JobApproval[];
  verdict?: string | null;
  ask?: string | null;
  projectId?: number | null;
  projectName?: string | null;
  result?: string | null;
  output?: string | null;
  answer?: string | null;
  sources?: ResultSource[] | null;
  given?: GivenNote[] | null;
  web?: boolean;
  answerItemId?: number | null;
  unpassed?: string | null;
}

export interface JobDetail {
  title: string;
  state: string;
  lines: string[];
  approvalLines: string[];
  canStop: boolean;
  canRedirect: boolean;
  spentShare: number;
  nowLine: string | null;
  timeLine: string | null;
  spendLine: string;
  resultLines: string[];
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

const UNKNOWN_STATE = "Status not known";
const UNREADABLE_APPROVAL = "An approval could not be read.";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function pence(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function parseTime(value: unknown): number {
  if (typeof value !== "string") return 0;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : 0;
}

function parseTimeOrNull(value: unknown): number | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

function waitingUntil(expiresAt: unknown, now: Date): string {
  const expires = parseTimeOrNull(expiresAt);
  const at = clock(new Date(expires ?? 0));
  const nowValid = now instanceof Date && Number.isFinite(now.getTime());
  if (expires === null || !nowValid) return `waiting until ${at}`;
  const deadline = new Date(expires);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(deadline) - day(now)) / 86_400_000);
  if (days === 0) return `waiting until ${at}`;
  if (days === 1) return `waiting until ${at} tomorrow`;
  return `waiting until ${at} on ${shortDay(deadline, now)}`;
}

function approvalLine(a: unknown, now: Date): string {
  const rec = asRecord(a);
  if (!rec) return UNREADABLE_APPROVAL;
  const amount = money(pence(rec.amountPence));
  switch (rec.state) {
    case "waiting":
      return `${amount} asked at ${clock(new Date(parseTime(rec.createdAt)))} · ${waitingUntil(rec.expiresAt, now)}`;
    case "approved": {
      const at = clock(new Date(parseTime(rec.answeredAt ?? rec.createdAt)));
      const how = rec.answeredHow === "passkey" ? " with Face ID" : "";
      return `${amount} approved${how} at ${at}`;
    }
    case "declined":
      return `${amount} declined at ${clock(new Date(parseTime(rec.answeredAt ?? rec.createdAt)))}`;
    case "expired":
      return `${amount} ran out of time at ${clock(new Date(parseTime(rec.expiresAt)))}`;
    default:
      return `${amount} in a state the app does not know`;
  }
}

export interface JobDetailOptions {
  /** Whether the verdict box at the top of the sheet is drawn. */
  verdictShown?: boolean;
}

export function jobDetail(j: JobDetailInput, now: Date, options: JobDetailOptions = {}): JobDetail {
  if (typeof j !== "object" || j === null || Array.isArray(j)) {
    throw new TypeError("job must be an object");
  }
  const status = typeof j.status === "string" ? j.status : "";
  let nowLine: string | null = null;
  let timeLine: string | null = null;

  if (status === "running") {
    const lastStep = text(j.lastStep);
    const stepAtTop = options.verdictShown !== false && lastStep.trim().length > 0;
    if (lastStep.length > 0 && !stepAtTop) nowLine = `Now: ${lastStep}`;
  }

  const started = parseTimeOrNull(j.startedAt);
  if (started !== null) {
    const ended = parseTimeOrNull(j.endedAt);
    if (ended !== null) {
      timeLine = `Took ${durationWords(ended - started)}`;
    } else {
      const nowMs = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : started;
      timeLine = `Running for ${durationWords(nowMs - started)}`;
    }
  }

  const spentPence = pence(j.spentPence);
  const budgetPence = pence(j.budgetPence);
  const spendLine = `Spent ${money(spentPence)} of ${money(budgetPence)}`;
  const lines = [nowLine, timeLine, spendLine].filter((line): line is string => line !== null);
  const ended = status === "passed" || status === "failed" || status === "stopped";
  const resultLines = ended
    ? plainReasons(text(j.verdict))
    : [];

  const share = budgetPence <= 0 ? 0 : spentPence / budgetPence;
  const spentShare = Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0;

  const rawApprovals = Array.isArray(j.approvals) ? j.approvals : [];
  const approvalLines = rawApprovals
    .map((a, index) => ({ a, index, at: parseTime(asRecord(a)?.createdAt) }))
    .sort((x, y) => x.at - y.at || x.index - y.index)
    .map(({ a }) => approvalLine(a, now));

  const state = Object.hasOwn(STATES, status)
    ? STATES[status as JobDetailInput["status"]]
    : UNKNOWN_STATE;

  return {
    title: text(j.title),
    state,
    lines,
    approvalLines,
    canStop: status === "queued" || status === "running" || status === "needs-you",
    canRedirect: status === "running",
    spentShare,
    nowLine,
    timeLine,
    spendLine,
    resultLines,
  };
}

export interface DetailApproval {
  id: string;
  jobTitle: string;
  amountPence: number;
  reason: string;
  createdAt: string;
  expiresAt: string;
  spentPence: number;
}

export interface JobDetailApprovals {
  cards: DetailApproval[];
  lines: string[];
}

/** A waiting approval becomes a card only when the sheet can answer; everything else stays a quiet line. */
export function jobDetailApprovals(
  job: JobDetailInput,
  approvals: unknown,
  now: Date,
  canAnswer: boolean,
): JobDetailApprovals {
  const raw = Array.isArray(approvals) ? approvals : [];
  const ordered = raw
    .map((a, index) => ({ a, index, at: parseTime(asRecord(a)?.createdAt) }))
    .sort((x, y) => x.at - y.at || x.index - y.index);
  const cards: DetailApproval[] = [];
  const lines: string[] = [];
  const jobTitle = typeof job === "object" && job !== null ? text(job.title) : "";
  const spentPence = typeof job === "object" && job !== null ? pence(job.spentPence) : 0;
  for (const { a } of ordered) {
    const rec = asRecord(a);
    if (canAnswer && rec && rec.state === "waiting" && typeof rec.id === "string" && rec.id.length > 0) {
      cards.push({
        id: rec.id,
        jobTitle,
        amountPence: pence(rec.amountPence),
        reason: text(rec.reason),
        createdAt: text(rec.createdAt),
        expiresAt: text(rec.expiresAt),
        spentPence,
      });
    } else {
      lines.push(approvalLine(a, now));
    }
  }
  return { cards, lines };
}

/** Whether any approval in the list is still waiting for an answer. */
export function hasWaitingApproval(approvals: unknown): boolean {
  if (!Array.isArray(approvals)) return false;
  return approvals.some((entry) => {
    const rec = asRecord(entry);
    return rec !== null && rec.state === "waiting";
  });
}

/** The verdict box is left out while an approval card has taken its place at the top of the sheet. */
export function jobDetailVerdictShown(approvalCards: number): boolean {
  return !(Number.isFinite(approvalCards) && approvalCards > 0);
}

export type StopLook = "danger" | "danger-quiet";

/** Stop is the quiet danger button while an approval waits, and full danger for a running job with nothing waiting. */
export function jobDetailStopLook(job: JobDetailInput, approvals?: unknown): StopLook {
  const status = typeof job === "object" && job !== null && !Array.isArray(job) ? text(job.status) : "";
  const canStop = status === "queued" || status === "running" || status === "needs-you";
  return canStop && (status === "needs-you" || hasWaitingApproval(approvals))
    ? "danger-quiet"
    : "danger";
}

export type VerdictTone = "ok" | "danger" | "attention" | "accent" | "neutral";

export interface VerdictCard {
  heading: string;
  sentence: string;
  facts: string[];
  tone: VerdictTone;
}

function cleanSentence(value: unknown): string {
  const line = capitalFirst(text(value).replace(/\s+/g, " ").trim());
  if (line === "") return "";
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

function waitingApprovalAmount(approvals: unknown): number | null {
  if (!Array.isArray(approvals)) return null;
  for (const entry of approvals) {
    const rec = asRecord(entry);
    if (rec && rec.state === "waiting") {
      const amount = pence(rec.amountPence);
      return amount > 0 ? amount : null;
    }
  }
  return null;
}

function verdictHeading(status: string): string {
  switch (status) {
    case "queued": return "Waiting";
    case "running": return "Running";
    case "needs-you": return "Needs your yes";
    case "stopping": return "Stopping";
    case "passed": return "Passed";
    case "failed": return "Failed";
    case "stopped": return "Stopped";
    default: return "Status not known";
  }
}

function verdictTone(status: string): VerdictTone {
  switch (status) {
    case "passed": return "ok";
    case "failed": return "danger";
    case "needs-you": return "attention";
    case "running": return "accent";
    default: return "neutral";
  }
}

function verdictSentence(j: JobDetailInput, status: string, workshopSetUp: boolean | null): string {
  const verdict = cleanSentence(plainVerdict(text(j.verdict)));
  switch (status) {
    case "passed":
      return leftOutLine(text(j.verdict)) || "Every check passed.";
    case "failed":
      return verdict !== "" ? verdict : "It did not finish and gave no reason.";
    case "stopped":
      return verdict !== "" ? verdict : "You ended it before it finished.";
    case "needs-you": {
      const amount = waitingApprovalAmount(j.approvals);
      return amount !== null
        ? `It asks for an answer to spend ${money(amount)}.`
        : JOB_NEEDS_YOU_LINE;
    }
    case "running": {
      const lastStep = cleanSentence(j.lastStep);
      return lastStep !== "" ? lastStep : "Work is under way.";
    }
    case "queued":
      return queuedWorkshopLine(status, workshopSetUp) ?? "It starts when the job runner is free.";
    case "stopping":
      return "It is finishing the step it is on.";
    default:
      return "The job's outcome is unclear.";
  }
}

function verdictFacts(j: JobDetailInput, status: string, now: Date): string[] {
  const facts: string[] = [];
  const spent = Math.max(0, pence(j.spentPence));
  const budget = Math.max(0, pence(j.budgetPence));
  if (spent > 0 || budget > 0) {
    facts.push(
      budget > 0
        ? `Spent ${money(spent)} of ${money(budget)}`
        : `Spent ${money(spent)}`,
    );
  }
  const started = parseTimeOrNull(j.startedAt);
  if (started !== null) {
    const ended = parseTimeOrNull(j.endedAt);
    if (ended !== null) {
      facts.push(`Took ${durationWords(ended - started)}`);
    } else if (status !== "passed" && status !== "failed" && status !== "stopped") {
      const nowMs = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : started;
      facts.push(`Running for ${durationWords(nowMs - started)}`);
    }
  }
  const worker = text(j.worker).trim() || text(j.model).trim();
  if (worker !== "") facts.push(worker);
  return facts;
}

/**
 * The one verdict card for a job's detail: what happened, why, and the facts that matter.
 * `workshopSetUp` is what System's status says; null means it is not known.
 */
export function verdictCard(j: JobDetailInput, now: Date, workshopSetUp: boolean | null = null): VerdictCard {
  if (typeof j !== "object" || j === null || Array.isArray(j)) {
    throw new TypeError("job must be an object");
  }
  const status = typeof j.status === "string" && Object.hasOwn(STATES, j.status) ? j.status : "";
  return {
    heading: verdictHeading(status),
    sentence: verdictSentence(j, status, workshopSetUp),
    facts: verdictFacts(j, status, now),
    tone: verdictTone(status),
  };
}

export const jobVerdict = verdictCard;

/** The plain line Work shows for a job that is waiting for an answer. */
export const JOB_NEEDS_YOU_LINE = "It asks for an answer before it goes on.";
export const JOB_NEEDS_YOU_SENTENCE = JOB_NEEDS_YOU_LINE;
export const JOB_NEEDS_YOU_WORDS = JOB_NEEDS_YOU_LINE;
export function jobNeedsYouLine(): string {
  return JOB_NEEDS_YOU_LINE;
}

export const JOB_DETAIL_TITLE = "Job";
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
  canAnswer?: boolean;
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
  if (input.error != null) {
    const reason = typeof input.error === "string" && input.error.length > 0
      ? input.error
      : JOB_DETAIL_ERROR_REASON;
    return {
      kind: "error",
      title: JOB_DETAIL_ERROR_TITLE,
      reason,
      detail: base,
    };
  }
  if (input.loading || input.approvals == null || input.steps == null) {
    return { kind: "loading", label: JOB_DETAIL_LOADING_LABEL, detail: base };
  }
  const approvalsList = Array.isArray(input.approvals) ? input.approvals : [];
  const stepsList = Array.isArray(input.steps) ? input.steps : [];
  const approvalCards = jobDetailApprovals(input.job, approvalsList, input.now, input.canAnswer === true).cards.length;
  const detail = jobDetail({ ...input.job, approvals: approvalsList }, input.now, {
    verdictShown: jobDetailVerdictShown(approvalCards),
  });
  const steps = stepLines(stepsList, input.now);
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

/** The sheet heading: the job's own title once it can be read, otherwise Job. */
export function jobDetailSheetTitle(state: JobDetailSurfaceState): string {
  if (typeof state !== "object" || state === null) return JOB_DETAIL_TITLE;
  switch (state.kind) {
    case "empty":
    case "one":
    case "many": {
      const title = state.detail?.title;
      return typeof title === "string" && title.trim() !== "" ? title : JOB_DETAIL_TITLE;
    }
    default:
      return JOB_DETAIL_TITLE;
  }
}

/** What the live region says when the job detail sheet changes state. Errors are alerts. */
export function jobDetailAnnouncement(state: JobDetailSurfaceState): string {
  if (!state || typeof state !== "object") return "";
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
    default:
      return "";
  }
}

/** The most characters of a title a phone's heading shows before it is cut. */
const HEADING_CHARS = 28;

/** What was asked, whole, to stand under the heading; null when the heading already says all of it. */
export function askInFull(title: unknown, ask: unknown): string | null {
  const name = typeof title === "string" ? title.trim() : "";
  const words = typeof ask === "string" ? ask.trim() : "";
  const whole = words !== "" ? words : name;
  return whole === "" || (whole === name && whole.length <= HEADING_CHARS) ? null : whole;
}
