import { ApprovalStore } from "../jobs/approvals.ts";
import { isJobId } from "../jobs/ids.ts";
import { JobStore } from "../jobs/jobs.ts";
import { StepStore } from "../jobs/steps.ts";
import { answerOf } from "../jobs/job-answer.ts";
import { fileNameFor, givenFiles, givenLine, WEB_CHOSEN_LINE } from "../jobs/job-files.ts";
import { checkStart, MAX_WAITING, startJob } from "../jobs/start.ts";
import type { RecordStore } from "../record/record.ts";

export interface JobDeps {
  jobs: JobStore;
  approvals: ApprovalStore;
  steps: StepStore;
  /** The record, for a job that was given items: what it was given, and the answer kept from it. */
  record?: RecordStore;
}

type Response = { status: number; body: object };

/** One item a job was given, as the job's sheet lists it. Its words are shown only while it may be read. */
export interface GivenItem {
  id: number;
  /** The name it travelled under; the answer names its sources by it. */
  name: string;
  kind: string | null;
  /** The item's first line, cut short; null when it is confidential or no longer in the record. */
  title: string | null;
  /** False when it has since been taken back or replaced. */
  current: boolean;
}

const TITLE_CHARS = 120;

function firstLine(text: string): string {
  const line = (text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "").trim();
  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1)}…` : line;
}

function givenList(record: RecordStore, ids: number[]): GivenItem[] {
  return ids.map((id) => {
    const item = record.get(id);
    if (!item || item.confidential) return { id, name: fileNameFor(id), kind: null, title: null, current: false };
    return {
      id,
      name: fileNameFor(id),
      kind: item.kind,
      title: firstLine(item.text),
      current: item.retractedAt === null && item.supersededBy === null,
    };
  });
}

export function jobDetail(d: JobDeps, id: string): Response {
  if (!isJobId(id)) return { status: 404, body: { error: "no such job" } };
  const job = d.jobs.get(id);
  if (!job) return { status: 404, body: { error: "no such job" } };
  const body = { job, approvals: d.approvals.forJob(id), steps: d.steps.forJob(id) };
  if (!d.record) return { status: 200, body };

  let given: number[] | null;
  try {
    given = d.jobs.givenItems(id);
  } catch {
    given = null;
  }
  const web = given === null && d.jobs.readsWeb(id);
  if (given === null && !web) return { status: 200, body };

  // A job that was given items, or the web, also says what it was given and, once it has passed and its answer
  // is kept, the answer's words and the item that holds them. A failed job carries
  // what it wrote apart from any answer, so that nothing can take it for one.
  const answer = job.status === "passed" ? answerOf(d.record, id) : null;
  const kept = answer !== null && answer.retractedAt === null;
  // What a failed job wrote may quote what it was given: once one of those is confidential or taken back, it is not shown.
  const mayShow = given === null || given.every((n) => { const item = d.record!.get(n); return item !== null && !item.confidential && item.retractedAt === null; });
  return {
    status: 200,
    body: {
      ...body,
      job: kept ? { ...job, result: answer.text } : job,
      ...(given === null ? { web: true } : { given: givenList(d.record, given) }),
      answerItemId: kept ? answer.id : null,
      ...(job.status === "failed" ? { unpassed: mayShow ? d.jobs.unpassed(id) : null } : {}),
    },
  };
}

/**
 * POST /api/jobs: checks the request, then, for a job that is given items, checks every item against
 * the record before the job exists. A refusal is a 400 with the reason in plain words and no job is made.
 * `approvalId` is repeated beside the body so the caller can send its notice.
 */
export function startRoute(
  d: JobDeps & { record: RecordStore; /** What this month's limit leaves for jobs, whatever they have taken of it already. */ leftForJobsPence?: number },
  request: unknown,
  now: Date,
): Response & { approvalId: string | null } {
  const checked = checkStart(request);
  if (!checked.ok) return { status: 400, body: { error: checked.error }, approvalId: null };
  const items = checked.input.items;
  if (items !== undefined) {
    const picked = givenFiles(d.record, items);
    if (!picked.ok) return { status: 400, body: { error: picked.error }, approvalId: null };
  }
  let result: ReturnType<typeof startJob>;
  try {
    // A job that may spend nothing passes no limit.
    result = d.leftForJobsPence === undefined || checked.input.budgetPence === 0 ? startJob(d.jobs, d.approvals, checked.input, now) : startJob(d.jobs, d.approvals, checked.input, now, d.leftForJobsPence, d.record.db);
  } catch (e) {
    // T75-05: too many jobs waiting is the person's to fix, not a fault here, so it is
    // answered with the reason in plain words and not as "something went wrong".
    if (e instanceof Error && (e.message.startsWith(`${MAX_WAITING} jobs are already waiting`) || e.message.startsWith("This would pass the monthly limit"))) {
      return { status: 400, body: { error: e.message }, approvalId: null };
    }
    throw e;
  }
  // Kept among the job's steps, which never change: what the owner chose, by number, and said.
  if (items !== undefined) d.steps.add(result.job.id, givenLine(items));
  if (checked.input.web === true) d.steps.add(result.job.id, WEB_CHOSEN_LINE);
  return { status: 201, body: result, approvalId: result.approvalId };
}
