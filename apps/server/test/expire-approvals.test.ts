import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { expireDue } from "../src/jobs/expire.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { RecordStore } from "../src/record/record.ts";

const createdAt = "2026-12-01T00:00:00.000Z";
const nowIso = "2026-12-02T00:00:00.000Z";

function startJob(jobs: JobStore, id: string): void {
  jobs.create({ id, title: `Job ${id}`, lane: "research", budgetPence: 1_000 });
  jobs.start(id);
  jobs.waitFor(id, "Waiting for approval");
}

test("due approvals expire and their jobs stop", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agnti-expire-approvals-"));
  const store = new RecordStore({ path: join(directory, "record.sqlite") });
  t.after(() => {
    try {
      store.db.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  const jobs = new JobStore(store.db, () => nowIso);
  const approvals = new ApprovalStore(store.db, () => createdAt);
  for (const id of ["due", "not-due", "answered"]) startJob(jobs, `job-${id}`);

  approvals.create({
    id: "approval-due",
    jobId: "job-due",
    amountPence: 100,
    reason: "Due approval",
    expiresAt: nowIso,
  });
  approvals.create({
    id: "approval-not-due",
    jobId: "job-not-due",
    amountPence: 100,
    reason: "Approval with time left",
    expiresAt: "2026-12-03T00:00:00.000Z",
  });
  approvals.create({
    id: "approval-answered",
    jobId: "job-answered",
    amountPence: 100,
    reason: "Answered approval",
    expiresAt: nowIso,
  });
  approvals.answer("approval-answered", "approve", "session");

  assert.deepEqual(expireDue(store.db, jobs, nowIso), ["approval-due"]);

  const expired = approvals.get("approval-due");
  assert.equal(expired?.state, "expired");
  assert.equal(expired?.answeredAt, nowIso);
  assert.equal(expired?.answeredHow, "expired");
  assert.equal(jobs.get("job-due")?.status, "stopped");
  assert.equal(jobs.get("job-due")?.verdict, "Not approved in time");

  assert.equal(approvals.get("approval-not-due")?.state, "waiting");
  assert.equal(approvals.get("approval-not-due")?.answeredAt, null);
  assert.equal(jobs.get("job-not-due")?.status, "needs-you");
  assert.equal(approvals.get("approval-answered")?.state, "approved");
  assert.equal(approvals.get("approval-answered")?.answeredAt, createdAt);
  assert.equal(approvals.get("approval-answered")?.answeredHow, "session");
  assert.equal(jobs.get("job-answered")?.status, "needs-you");

  const unchanged = [
    approvals.get("approval-due"),
    approvals.get("approval-not-due"),
    approvals.get("approval-answered"),
    jobs.get("job-due"),
    jobs.get("job-not-due"),
    jobs.get("job-answered"),
  ];
  assert.deepEqual(expireDue(store.db, jobs, nowIso), []);
  assert.deepEqual(
    [
      approvals.get("approval-due"),
      approvals.get("approval-not-due"),
      approvals.get("approval-answered"),
      jobs.get("job-due"),
      jobs.get("job-not-due"),
      jobs.get("job-answered"),
    ],
    unchanged,
  );
});
