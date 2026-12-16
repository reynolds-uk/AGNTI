import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { checkStart, startJob } from "../src/jobs/start.ts";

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
  const dir = mkdtempSync(join(tmpdir(), "agnti-start-"));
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

test("checkStart accepts a good request", () => {
  const result = checkStart(valid());
  assert.deepEqual(result, { ok: true, input: valid() });
});

test("checkStart checks the title", () => {
  assert.equal(checkStart({ ...valid(), title: "" }).ok, false);
  assert.equal(checkStart({ ...valid(), title: "x".repeat(120) }).ok, true);
  assert.equal(checkStart({ ...valid(), title: "x".repeat(121) }).ok, false);
  assert.equal(checkStart({ ...valid(), title: "One\nTwo" }).ok, false);
  assert.equal(checkStart({ ...valid(), title: 5 }).ok, false);
  assert.equal(checkStart({ ...valid(), title: undefined }).ok, false);
});

test("checkStart checks the lane", () => {
  assert.equal(checkStart({ ...valid(), lane: "build" }).ok, true);
  assert.equal(checkStart({ ...valid(), lane: "other" }).ok, false);
  assert.equal(checkStart({ ...valid(), lane: undefined }).ok, false);
});

test("checkStart checks the ask", () => {
  assert.equal(checkStart({ ...valid(), ask: "" }).ok, false);
  assert.equal(checkStart({ ...valid(), ask: "x".repeat(4000) }).ok, true);
  assert.equal(checkStart({ ...valid(), ask: "x".repeat(4001) }).ok, false);
  assert.equal(checkStart({ ...valid(), ask: 5 }).ok, false);
});

test("checkStart checks the budget", () => {
  assert.equal(checkStart({ ...valid(), budgetPence: 0 }).ok, true);
  assert.equal(checkStart({ ...valid(), budgetPence: 5000 }).ok, true);
  assert.equal(checkStart({ ...valid(), budgetPence: -1 }).ok, false);
  assert.equal(checkStart({ ...valid(), budgetPence: 5001 }).ok, false);
  assert.equal(checkStart({ ...valid(), budgetPence: 12.5 }).ok, false);
  assert.equal(checkStart({ ...valid(), budgetPence: "120" }).ok, false);
});

test("checkStart refuses anything that is not an object and any other key", () => {
  assert.equal(checkStart(null).ok, false);
  assert.equal(checkStart("text").ok, false);
  assert.equal(checkStart([]).ok, false);
  const extra = checkStart({ ...valid(), projectId: 1 });
  assert.equal(extra.ok, false);
  if (!extra.ok) assert.match(extra.error, /unexpected field/);
});

test("a job with no budget is queued and has no approval", () => {
  const { jobs, approvals, done } = open();
  try {
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 0 }, NOW);
    assert.equal(result.approvalId, null);
    assert.equal(result.job.status, "queued");
    assert.equal(result.job.budgetPence, 0);
    assert.equal(result.job.title, "Research suppliers");
    assert.equal(result.job.lane, "research");
    assert.ok(result.job.id.startsWith("job-20261216-0900-"));
    assert.deepEqual(jobs.get(result.job.id), result.job);
    assert.deepEqual(approvals.forJob(result.job.id), []);
  } finally {
    done();
  }
});

test("a job with a budget waits for a spend approval of the whole budget", () => {
  const { jobs, approvals, done } = open();
  try {
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 120 }, NOW);
    assert.equal(result.approvalId, `${result.job.id}-spend`);
    assert.equal(result.job.status, "needs-you");
    assert.equal(result.job.lastStep, "Waiting for your yes to spend");
    assert.equal(result.job.budgetPence, 120);

    const approval = approvals.get(result.approvalId!);
    assert.ok(approval);
    assert.equal(approval.kind, "spend");
    assert.equal(approval.jobId, result.job.id);
    assert.equal(approval.amountPence, 120);
    assert.equal(approval.reason, "Spend up to £1.20 on: Research suppliers");
    assert.equal(approval.state, "waiting");
    assert.equal(approval.expiresAt, "2026-12-17T09:00:00.000Z");
  } finally {
    done();
  }
});

test("approving the spend lets the job go back in the queue", () => {
  const { jobs, approvals, setNow, done } = open();
  try {
    const result = startJob(jobs, approvals, { ...valid(), budgetPence: 120 }, NOW);
    setNow("2026-12-16T09:15:00.000Z");
    const answered = approvals.answer(result.approvalId!, "approve", "passkey");
    assert.equal(answered.state, "approved");
    const released = jobs.release(result.job.id);
    assert.equal(released.status, "queued");
    assert.equal(jobs.get(result.job.id)!.status, "queued");
  } finally {
    done();
  }
});
