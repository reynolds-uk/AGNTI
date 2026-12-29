import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { startJob } from "../src/jobs/start.ts";

const NOW = new Date("2026-12-16T09:00:00.000Z");

function valid() {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 120,
  };
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-start-ceiling-"));
  let now = NOW.toISOString();
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: () => now });
  const jobs = new JobStore(store.db, () => now);
  const approvals = new ApprovalStore(store.db, () => now);
  return {
    store,
    jobs,
    approvals,
    setNow: (value: string) => { now = value; },
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("a job under the monthly ceiling starts", () => {
  const { store, jobs, approvals, done } = open();
  try {
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 120 }, NOW, 500, store.db);
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.budgetPence, 120);
    assert.equal(result.approvalId, `${result.job.id}-spend`);
  } finally {
    done();
  }
});

test("a job that lands exactly on the monthly ceiling starts", () => {
  const { store, jobs, approvals, done } = open();
  try {
    startJob(jobs, approvals, { ...valid(), budgetPence: 300 }, NOW, 500, store.db);
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 200 }, NOW, 500, store.db);
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.budgetPence, 200);
  } finally {
    done();
  }
});

test("a job one penny over the monthly ceiling is refused with the words", () => {
  const { store, jobs, approvals, done } = open();
  try {
    startJob(jobs, approvals, { ...valid(), budgetPence: 400 }, NOW, 500, store.db);
    assert.throws(
      () => startJob(jobs, approvals, { ...valid(), budgetPence: 101 }, NOW, 500, store.db),
      { message: "This would pass the monthly limit: £1.00 is left of it for jobs." },
    );
    assert.equal(jobs.list("needs-you").length, 1);
  } finally {
    done();
  }
});

test("declined jobs do not count towards the monthly ceiling", () => {
  const { store, jobs, approvals, done } = open();
  try {
    const declined = startJob(jobs, approvals, { ...valid(), budgetPence: 300 }, NOW, 500, store.db);
    jobs.finish(declined.job.id, "stopped", "Not approved");
    const expired = startJob(jobs, approvals, { ...valid(), budgetPence: 200 }, NOW, 500, store.db);
    jobs.finish(expired.job.id, "stopped", "Not approved in time");

    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 500 }, NOW, 500, store.db);
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.budgetPence, 500);
  } finally {
    done();
  }
});

test("last month's jobs do not count towards the monthly ceiling", () => {
  const { store, jobs, approvals, setNow, done } = open();
  try {
    const lastMonth = "2026-11-20T09:00:00.000Z";
    setNow(lastMonth);
    startJob(jobs, approvals, { ...valid(), budgetPence: 400 }, new Date(lastMonth), 500, store.db);

    setNow(NOW.toISOString());
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 500 }, NOW, 500, store.db);
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.budgetPence, 500);
  } finally {
    done();
  }
});

test("without a ceiling a job starts as before", () => {
  const { jobs, approvals, done } = open();
  try {
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 5000 }, NOW);
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.budgetPence, 5000);
    assert.equal(result.approvalId, `${result.job.id}-spend`);
  } finally {
    done();
  }
});
