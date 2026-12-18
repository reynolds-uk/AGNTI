import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { startForWorker } from "../src/jobs/start-for-worker.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function builder(): WorkerProfile {
  return {
    profileVersion: 1,
    id: "build-worker-01",
    role: "Builder",
    lane: "build",
    adapter: "local-worker",
    model: "model-1.fast",
    budgetPence: 500,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time", "a-decision"],
  };
}

function input(budgetPence: number) {
  return {
    title: "Build the page",
    lane: "build" as const,
    ask: "Build a single page for the project.",
    budgetPence,
  };
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-worker-ceiling-"));
  const now = clock();
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now });
  const jobs = new JobStore(store.db, now);
  const approvals = new ApprovalStore(store.db, now);
  const jobCount = () => {
    const row = store.db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number };
    return row.n;
  };
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, approvals, jobCount, done };
}

test("a £3 job with a £10 ceiling starts and waits for a yes", () => {
  const { jobs, approvals, jobCount, done } = open();
  try {
    const result = startForWorker(jobs, approvals, builder(), input(300), new Date("2026-12-16T09:00:00Z"), 1000);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.budgetPence, 300);
    assert.ok(result.approvalId);
    assert.equal(approvals.forJob(result.job.id).length, 1);
    assert.equal(jobCount(), 1);
  } finally {
    done();
  }
});

test("a £3 job with a £2 ceiling throws the ceiling's words and makes no row", () => {
  const { jobs, approvals, jobCount, done } = open();
  try {
    const result = startForWorker(jobs, approvals, builder(), input(300), new Date("2026-12-16T09:00:00Z"), 200);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.error, /pass the monthly limit of £2\.00/);
    assert.match(result.error, /£2\.00 is left/);
    assert.equal(jobCount(), 0);
  } finally {
    done();
  }
});

test("a £6 job is refused by the worker's own limit before the ceiling is looked at", () => {
  const { jobs, approvals, jobCount, done } = open();
  try {
    const result = startForWorker(jobs, approvals, builder(), input(600), new Date("2026-12-16T09:00:00Z"), 1000);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.error, /may spend up to £5\.00 a job/);
    assert.equal(jobCount(), 0);
  } finally {
    done();
  }
});
