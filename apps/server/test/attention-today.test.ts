import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { startJob } from "../src/jobs/start.ts";
import { attention } from "../src/attention/today.ts";

const NOW = "2026-12-16T09:00:00.000Z";

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-attention-"));
  let current = NOW;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: () => current });
  const jobs = new JobStore(store.db, () => current);
  const approvals = new ApprovalStore(store.db, () => current);
  const setNow = (iso: string) => {
    current = iso;
  };
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, approvals, setNow, done };
}

test("attention lists approvals, needs-you, running, failed and commitments", () => {
  const { store, jobs, approvals, setNow, done } = open();
  try {
    const first = startJob(
      jobs,
      approvals,
      { title: "Price check", lane: "research", ask: "Check prices", budgetPence: 500 },
      new Date("2026-12-16T08:00:00.000Z"),
      store.db,
    );
    const second = startJob(
      jobs,
      approvals,
      { title: "Second check", lane: "research", ask: "Check more prices", budgetPence: 200 },
      new Date("2026-12-16T08:30:00.000Z"),
      store.db,
    );

    const queued = startJob(
      jobs,
      approvals,
      { title: "Queued job", lane: "build", ask: "Build it", budgetPence: 0 },
      new Date(NOW),
      store.db,
    );
    const running = startJob(
      jobs,
      approvals,
      { title: "Running job", lane: "research", ask: "Run it", budgetPence: 0 },
      new Date(NOW),
      store.db,
    );
    jobs.start(running.job.id);

    const failed = startJob(
      jobs,
      approvals,
      { title: "Failed job", lane: "research", ask: "Try it", budgetPence: 0 },
      new Date(NOW),
      store.db,
    );
    jobs.start(failed.job.id);
    jobs.finish(failed.job.id, "failed", "No luck");

    setNow("2026-12-15T07:00:00.000Z");
    const oldFailed = startJob(
      jobs,
      approvals,
      { title: "Old failure", lane: "research", ask: "Try again", budgetPence: 0 },
      new Date("2026-12-15T07:00:00.000Z"),
      store.db,
    );
    jobs.start(oldFailed.job.id);
    jobs.finish(oldFailed.job.id, "failed", "Old news");
    setNow(NOW);

    const expired = approvals.create({
      id: "expired-spend",
      jobId: first.job.id,
      amountPence: 100,
      reason: "Too late",
      expiresAt: "2026-12-16T08:45:00.000Z",
    });
    assert.equal(expired.state, "waiting");

    const sourceId = store.addSource({ kind: "conversation", title: "Planning chat" });
    const older = store.save({
      kind: "commitment",
      text: "Send the draft on Friday",
      origin: "said",
      sourceId,
    });
    const confidential = store.save({
      kind: "commitment",
      text: "Private promise",
      origin: "said",
      sourceId,
      confidential: true,
    });
    const takenBack = store.save({
      kind: "commitment",
      text: "Taken back promise",
      origin: "said",
      sourceId,
    });
    assert.equal(store.retract(takenBack.id, 60), true);
    setNow("2026-12-16T09:01:00.000Z");
    const newer = store.save({
      kind: "commitment",
      text: "Book the room",
      origin: "said",
      sourceId,
    });
    setNow(NOW);

    const result = attention(store.db, NOW);

    assert.deepEqual(result.approvals, [
      { id: first.approvalId!, jobTitle: "Price check", amountPence: 500, expiresAt: "2026-12-17T08:00:00.000Z" },
      { id: second.approvalId!, jobTitle: "Second check", amountPence: 200, expiresAt: "2026-12-17T08:30:00.000Z" },
    ]);
    assert.ok(!result.approvals.some((a) => a.id === "expired-spend"));

    assert.deepEqual(result.needsYou.map((j) => j.id), [second.job.id, first.job.id]);

    assert.deepEqual(result.failed, [
      { id: failed.job.id, title: "Failed job", endedAt: NOW },
    ]);
    assert.ok(!result.failed.some((j) => j.id === oldFailed.job.id));

    assert.deepEqual(result.running.map((j) => j.id).sort(), [queued.job.id, running.job.id].sort());

    assert.deepEqual(result.commitments, [
      { id: older.id, text: "Send the draft on Friday", due: "2026-12-18" },
      { id: newer.id, text: "Book the room", due: null },
    ]);
    assert.ok(!result.commitments.some((c) => c.id === confidential.id));
    assert.ok(!result.commitments.some((c) => c.id === takenBack.id));
  } finally {
    done();
  }
});

test("attention names a job stuck when it started over an hour and a half ago", () => {
  const { store, jobs, approvals, setNow, done } = open();
  try {
    setNow("2026-12-16T07:00:00.000Z");
    const slow = startJob(
      jobs,
      approvals,
      { title: "Slow job", lane: "research", ask: "Take a while", budgetPence: 0 },
      new Date("2026-12-16T07:00:00.000Z"),
      store.db,
    );
    jobs.start(slow.job.id);
    setNow(NOW);

    const result = attention(store.db, NOW);

    assert.deepEqual(result.stuck, [
      { id: slow.job.id, title: "Slow job", minutes: 120 },
    ]);
    assert.ok(!result.running.some((j) => j.id === slow.job.id));
  } finally {
    done();
  }
});

test("attention keeps at most ten current commitments, newest first", () => {
  const { store, setNow, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Planning chat" });
    const ids: number[] = [];
    for (let i = 0; i < 12; i++) {
      setNow(`2026-12-16T09:${String(i).padStart(2, "0")}:00.000Z`);
      ids.push(
        store.save({
          kind: "commitment",
          text: `Commitment ${i}`,
          origin: "said",
          sourceId,
        }).id,
      );
    }

    const result = attention(store.db, NOW);
    assert.equal(result.commitments.length, 10);
    assert.deepEqual(
      result.commitments.map((c) => c.id),
      ids.slice(2).reverse(),
    );
  } finally {
    done();
  }
});

test("attention puts commitments with a date first, soonest first", () => {
  const { store, setNow, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Planning chat" });
    setNow("2026-12-16T09:02:00.000Z");
    const undated = store.save({
      kind: "commitment",
      text: "send the plans",
      origin: "said",
      sourceId,
    });
    setNow("2026-12-16T09:01:00.000Z");
    const friday = store.save({
      kind: "commitment",
      text: "call the builder by Friday",
      origin: "said",
      sourceId,
    });
    setNow("2026-12-16T09:00:00.000Z");
    const twentieth = store.save({
      kind: "commitment",
      text: "pay the deposit on the 20th",
      origin: "said",
      sourceId,
    });

    const result = attention(store.db, NOW);

    assert.deepEqual(result.commitments, [
      { id: friday.id, text: "call the builder by Friday", due: "2026-12-18" },
      { id: twentieth.id, text: "pay the deposit on the 20th", due: "2026-12-20" },
      { id: undated.id, text: "send the plans", due: null },
    ]);
  } finally {
    done();
  }
});
