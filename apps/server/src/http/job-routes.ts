import { ApprovalStore } from "../jobs/approvals.ts";
import { isJobId } from "../jobs/ids.ts";
import { JobStore } from "../jobs/jobs.ts";
import { StepStore } from "../jobs/steps.ts";

export interface JobDeps {
  jobs: JobStore;
  approvals: ApprovalStore;
  steps: StepStore;
}

type Response = { status: number; body: object };

export function jobDetail(d: JobDeps, id: string): Response {
  if (!isJobId(id)) return { status: 404, body: { error: "no such job" } };
  const job = d.jobs.get(id);
  if (!job) return { status: 404, body: { error: "no such job" } };
  return {
    status: 200,
    body: { job, approvals: d.approvals.forJob(id), steps: d.steps.forJob(id) },
  };
}
