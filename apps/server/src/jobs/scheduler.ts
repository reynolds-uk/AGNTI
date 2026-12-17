// Running the schedules whose time has come: start a job for each, and move it on.
import type { ApprovalStore } from "./approvals.ts";
import type { JobStore } from "./jobs.ts";
import type { ScheduleStore } from "./schedules.ts";
import { startJob } from "./start.ts";

export function runDue(
  d: { schedules: ScheduleStore; jobs: JobStore; approvals: ApprovalStore },
  now: Date,
  ceilingPence?: number,
): { started: string[]; errors: string[] } {
  const started: string[] = [];
  const errors: string[] = [];

  for (const schedule of d.schedules.due(now.toISOString())) {
    const input = {
      title: schedule.title,
      lane: schedule.lane,
      ask: schedule.ask,
      budgetPence: schedule.budgetPence,
    };

    let jobId: string | null = null;
    try {
      const result = ceilingPence === undefined
        ? startJob(d.jobs, d.approvals, input, now)
        : startJob(d.jobs, d.approvals, input, now, ceilingPence, d.schedules.database);
      jobId = result.job.id;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${schedule.title}: ${message}`);
    }

    d.schedules.ran(schedule.id, jobId, now);
    if (jobId !== null) started.push(jobId);
  }

  return { started, errors };
}
