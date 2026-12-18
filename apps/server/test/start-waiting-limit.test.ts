import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { MAX_WAITING, startJob } from "../src/jobs/start.ts";

const NOW = new Date("2026-12-16T09:00:00.000Z");

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-waiting-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const approvals = new ApprovalStore(store.db, clock());
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, approvals, done };
}

function input(budgetPence = 0) {
  return {
    title: "Research suppliers",
    lane: "research" as const,
    ask: "Find three suppliers for the packaging.",
    budgetPence,
  };
}

test("20 jobs may wait to start and the 21st is refused without a row", () => {
  const { jobs, approvals, done } = open();
  try {
    assert.equal(MAX_WAITING, 20);
    const started = [];
    for (let i = 0; i < 20; i += 1) {
      started.push(startJob(jobs, approvals, input(), NOW).job);
    }
    assert.equal(jobs.list("running").length, 20);

    assert.throws(
      () => startJob(jobs, approvals, input(), NOW),
      { message: "20 jobs are already waiting. Let some finish or stop them first." },
    );
    assert.equal(jobs.list("running").length, 20);
    assert.equal(jobs.list("finished").length, 0);

    jobs.finish(started[0].id, "passed", null);
    const next = startJob(jobs, approvals, input(), NOW);
    assert.equal(next.job.status, "queued");
    assert.equal(jobs.list("running").length, 20);
    assert.equal(jobs.list("finished").length, 1);
  } finally {
    done();
  }
});

test("jobs waiting for an approval count towards the limit", () => {
  const { jobs, approvals, done } = open();
  try {
    for (let i = 0; i < 20; i += 1) {
      startJob(jobs, approvals, input(100), NOW);
    }
    assert.equal(jobs.list("needs-you").length, 20);
    assert.throws(
      () => startJob(jobs, approvals, input(100), NOW),
      { message: "20 jobs are already waiting. Let some finish or stop them first." },
    );
    assert.equal(jobs.list("needs-you").length, 20);
  } finally {
    done();
  }
});
