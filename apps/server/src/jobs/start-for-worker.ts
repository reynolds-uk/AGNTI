// Starting a job for a named worker: apply the profile's limits, then start it.
import type { DatabaseSync } from "node:sqlite";
import type { WorkerProfile } from "../../../../packages/shared/src/worker-profile.ts";
import type { ApprovalStore } from "./approvals.ts";
import { applyProfile } from "./apply-profile.ts";
import type { JobStore } from "./jobs.ts";
import type { Job } from "./jobs.ts";
import { startJob } from "./start.ts";
import type { StartInput } from "./start.ts";

export function startForWorker(
  jobs: JobStore,
  approvals: ApprovalStore,
  profile: WorkerProfile,
  input: StartInput,
  now: Date,
  ceilingPence?: number,
): { ok: true; job: Job; approvalId: string | null; timeLimitSeconds: number } | { ok: false; error: string } {
  const applied = applyProfile(input, profile);
  if (!applied.ok) return applied;

  const withModel: StartInput = {
    ...applied.input,
    model: applied.model ?? undefined,
  };

  try {
    const db = (jobs as unknown as { db: DatabaseSync }).db;
    const result =
      ceilingPence === undefined
        ? startJob(jobs, approvals, withModel, now)
        : startJob(jobs, approvals, withModel, now, ceilingPence, db);
    return {
      ok: true,
      job: result.job,
      approvalId: result.approvalId,
      timeLimitSeconds: applied.timeLimitSeconds,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
