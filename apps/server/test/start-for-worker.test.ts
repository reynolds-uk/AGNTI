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

const NOW = new Date("2026-12-16T09:00:00.000Z");

function researcher(overrides: Partial<WorkerProfile> = {}): WorkerProfile {
  return {
    profileVersion: 1,
    id: "research-worker-01",
    role: "Researcher",
    lane: "research",
    adapter: "local-worker",
    model: "alpha-1",
    budgetPence: 250,
    timeLimitSeconds: 300,
    mayAskFor: ["more-time", "a-decision"],
    ...overrides,
  };
}

function validInput() {
  return {
    title: "Research suppliers",
    lane: "research" as const,
    ask: "Find three suppliers for the packaging.",
    budgetPence: 120,
  };
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-start-worker-"));
  let now = NOW.toISOString();
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: () => now });
  const jobs = new JobStore(store.db, () => now);
  const approvals = new ApprovalStore(store.db, () => now);
  const jobCount = () => {
    const row = store.db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number };
    return row.n;
  };
  return {
    store,
    jobs,
    approvals,
    jobCount,
    setNow: (value: string) => { now = value; },
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("a research worker with a model starts a job with that model", () => {
  const { jobs, approvals, done } = open();
  try {
    const result = startForWorker(jobs, approvals, researcher(), validInput(), NOW);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.job.model, "alpha-1");
    assert.equal(result.job.lane, "research");
    assert.equal(result.job.title, "Research suppliers");
    assert.equal(result.approvalId, `${result.job.id}-spend`);
    assert.equal(result.timeLimitSeconds, 300);
  } finally {
    done();
  }
});

test("a budget over the worker's limit is refused and makes no job", () => {
  const { jobs, approvals, jobCount, done } = open();
  try {
    const result = startForWorker(
      jobs,
      approvals,
      researcher({ budgetPence: 100 }),
      { ...validInput(), budgetPence: 120 },
      NOW,
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.error, /up to £1\.00/);
    assert.equal(jobCount(), 0);
  } finally {
    done();
  }
});

test("a build input for a research worker is refused", () => {
  const { jobs, approvals, jobCount, done } = open();
  try {
    const result = startForWorker(
      jobs,
      approvals,
      researcher(),
      { ...validInput(), lane: "build" },
      NOW,
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.error, /does build jobs only/);
    assert.equal(jobCount(), 0);
  } finally {
    done();
  }
});

test("a worker with no model starts a job with a null model", () => {
  const { jobs, approvals, done } = open();
  try {
    const result = startForWorker(jobs, approvals, researcher({ model: null }), validInput(), NOW);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.job.model, null);
    assert.equal(result.timeLimitSeconds, 300);
  } finally {
    done();
  }
});
