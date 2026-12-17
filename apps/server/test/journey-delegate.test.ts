import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { startJob } from "../src/jobs/start.ts";
import { expireDue } from "../src/jobs/expire.ts";
import { tick } from "../src/jobs/runner.ts";
import type { RunnerDispatch } from "../src/jobs/runner.ts";
import { makeDispatchInput, runnerJobs } from "../src/jobs/runner-adapter.ts";

class FakeDispatch implements RunnerDispatch {
  started: string[] = [];
  private statusCalls = new Map<string, number>();

  async start(manifest: object, _prompt: string): Promise<void> {
    this.started.push(String((manifest as { jobId?: string }).jobId ?? ""));
  }

  async status(id: string): Promise<{ state: "running" | "passed" | "failed" | "stopped"; lastStep: string | null }> {
    const calls = (this.statusCalls.get(id) ?? 0) + 1;
    this.statusCalls.set(id, calls);
    if (calls === 1) return { state: "running", lastStep: "Reading the first page" };
    return { state: "passed", lastStep: "Checking the result" };
  }

  async result(_id: string) {
    return { verdict: "passed" as const, reasons: ["Found three suppliers"], pence: 12 };
  }

  async stop(_id: string): Promise<void> {}
}

test("a job asked for, approved, run on a fake workshop and finished", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agnti-journey-delegate-"));
  const store = new RecordStore({ path: join(directory, "record.sqlite") });
  t.after(() => {
    try {
      store.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  const at = new Date("2026-12-16T09:00:00.000Z");
  let now = at.toISOString();
  const clock = () => now;
  const jobs = new JobStore(store.db, clock);
  const approvals = new ApprovalStore(store.db, clock);

  const approved = startJob(
    jobs,
    approvals,
    {
      title: "Research suppliers",
      lane: "research",
      ask: "Find three suppliers for the packaging.",
      budgetPence: 50,
    },
    at,
  );
  assert.equal(approved.job.budgetPence, 50);
  assert.equal(approved.job.status, "needs-you");
  assert.ok(approved.approvalId);

  const answered = approvals.answer(approved.approvalId, "approve", "session");
  assert.equal(answered.state, "approved");
  assert.equal(jobs.release(approved.job.id).status, "queued");

  const declined = startJob(
    jobs,
    approvals,
    {
      title: "Check delivery dates",
      lane: "research",
      ask: "Check the delivery dates for the packaging.",
      budgetPence: 50,
    },
    at,
  );
  assert.ok(declined.approvalId);
  assert.equal(approvals.answer(declined.approvalId, "decline", "session").state, "declined");
  jobs.finish(declined.job.id, "stopped", "Not approved");
  assert.equal(jobs.get(declined.job.id)?.status, "stopped");

  const expired = startJob(
    jobs,
    approvals,
    {
      title: "Compare prices",
      lane: "research",
      ask: "Compare the prices from three suppliers.",
      budgetPence: 50,
    },
    at,
  );
  assert.ok(expired.approvalId);
  now = "2026-12-17T10:00:00.000Z";
  assert.deepEqual(expireDue(store.db, jobs, now), [expired.approvalId]);
  assert.equal(approvals.get(expired.approvalId)?.state, "expired");
  assert.equal(jobs.get(expired.job.id)?.status, "stopped");
  assert.equal(jobs.get(expired.job.id)?.verdict, "Not approved in time");

  const dispatch = new FakeDispatch();
  const make = (job: { id: string; title: string; lane: "research" | "build"; budgetPence: number }) => {
    const full = jobs.get(job.id);
    if (!full) throw new Error(`no job ${job.id}`);
    return makeDispatchInput(full, {
      adapter: { research: "research-adapter", build: "build-adapter" },
      adapterVersion: "1.0.0",
      models: ["model-a"],
      timeLimitSeconds: 600,
      now: new Date(now),
    });
  };

  for (let i = 0; i < 5; i += 1) {
    await tick(runnerJobs(jobs), dispatch, make);
    if (jobs.get(approved.job.id)?.status === "passed") break;
  }

  const finished = jobs.get(approved.job.id);
  assert.equal(finished?.status, "passed");
  assert.equal(finished?.spentPence, 12);
  assert.equal(finished?.lastStep, "Checking the result");
  assert.deepEqual(dispatch.started, [approved.job.id]);

  assert.equal(jobs.get(declined.job.id)?.status, "stopped");
  assert.equal(jobs.get(expired.job.id)?.status, "stopped");
  assert.ok(!dispatch.started.includes(declined.job.id));
  assert.ok(!dispatch.started.includes(expired.job.id));
});
