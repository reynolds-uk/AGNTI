import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";

const START = "2026-12-16T09:00:00.000Z";
const EXPIRES = "2026-12-16T10:00:00.000Z";

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-approvals-"));
  let now = START;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: () => now });
  const jobs = new JobStore(store.db, () => now);
  const approvals = new ApprovalStore(store.db, () => now);
  jobs.create({ id: "job-1", title: "Survey", lane: "research", budgetPence: 500 });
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

test("an approval is created waiting and read back", () => {
  const { approvals, done } = open();
  try {
    const created = approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 250,
      reason: "Run the supplier survey",
      expiresAt: EXPIRES,
    });
    assert.deepEqual(created, {
      id: "appr-1",
      jobId: "job-1",
      kind: "spend",
      amountPence: 250,
      reason: "Run the supplier survey",
      state: "waiting",
      createdAt: START,
      expiresAt: EXPIRES,
      answeredAt: null,
      answeredHow: null,
    });
    assert.deepEqual(approvals.get("appr-1"), created);
    assert.equal(approvals.get("missing"), null);
  } finally {
    done();
  }
});

test("an approval can be approved once", () => {
  const { approvals, setNow, done } = open();
  try {
    approvals.create({
      id: "appr-1", jobId: "job-1", amountPence: 250,
      reason: "Run the supplier survey", expiresAt: EXPIRES,
    });
    setNow("2026-12-16T09:15:00.000Z");
    const answered = approvals.answer("appr-1", "approve", "passkey");
    assert.equal(answered.state, "approved");
    assert.equal(answered.answeredAt, "2026-12-16T09:15:00.000Z");
    assert.equal(answered.answeredHow, "passkey");
    assert.deepEqual(approvals.get("appr-1"), answered);
  } finally {
    done();
  }
});

test("an approval can be declined", () => {
  const { approvals, done } = open();
  try {
    approvals.create({
      id: "appr-1", jobId: "job-1", amountPence: 250,
      reason: "Run the supplier survey", expiresAt: EXPIRES,
    });
    const answered = approvals.answer("appr-1", "decline", "session");
    assert.equal(answered.state, "declined");
    assert.equal(answered.answeredHow, "session");
    assert.ok(answered.answeredAt);
  } finally {
    done();
  }
});

test("an answer after expiresAt gives expired", () => {
  const { approvals, setNow, done } = open();
  try {
    approvals.create({
      id: "appr-1", jobId: "job-1", amountPence: 250,
      reason: "Run the supplier survey", expiresAt: EXPIRES,
    });
    setNow(EXPIRES);
    const answered = approvals.answer("appr-1", "approve", "passkey");
    assert.equal(answered.state, "expired");
    assert.equal(answered.answeredAt, EXPIRES);
    assert.equal(answered.answeredHow, "passkey");
  } finally {
    done();
  }
});

test("a second answer is refused", () => {
  const { approvals, done } = open();
  try {
    approvals.create({
      id: "appr-1", jobId: "job-1", amountPence: 250,
      reason: "Run the supplier survey", expiresAt: EXPIRES,
    });
    approvals.answer("appr-1", "approve", "passkey");
    assert.throws(() => approvals.answer("appr-1", "decline", "session"), /this was already answered/);
    assert.equal(approvals.get("appr-1")!.state, "approved");
  } finally {
    done();
  }
});

test("the database refuses to delete an approval or change an answered one", () => {
  const { store, approvals, done } = open();
  try {
    approvals.create({
      id: "appr-1", jobId: "job-1", amountPence: 250,
      reason: "Run the supplier survey", expiresAt: EXPIRES,
    });
    assert.throws(() => store.db.prepare("DELETE FROM approvals WHERE id = ?").run("appr-1"), /never deleted/);
    approvals.answer("appr-1", "approve", "passkey");
    assert.throws(
      () => store.db.prepare("UPDATE approvals SET state = 'declined' WHERE id = ?").run("appr-1"),
      /answered approval does not change/,
    );
    assert.equal(approvals.get("appr-1")!.state, "approved");
  } finally {
    done();
  }
});

test("waiting leaves out expired and answered approvals, oldest first", () => {
  const { approvals, setNow, done } = open();
  try {
    approvals.create({
      id: "appr-expired", jobId: "job-1", amountPence: 100,
      reason: "Early ask", expiresAt: "2026-12-16T09:30:00.000Z",
    });
    approvals.create({
      id: "appr-answered", jobId: "job-1", amountPence: 100,
      reason: "Answered ask", expiresAt: EXPIRES,
    });
    approvals.answer("appr-answered", "decline", "session");
    approvals.create({
      id: "appr-older", jobId: "job-1", amountPence: 100,
      reason: "Older waiting ask", expiresAt: EXPIRES,
    });
    setNow("2026-12-16T09:05:00.000Z");
    approvals.create({
      id: "appr-newer", jobId: "job-1", amountPence: 100,
      reason: "Newer waiting ask", expiresAt: EXPIRES,
    });
    const atNineThirty = "2026-12-16T09:30:00.000Z";
    setNow(atNineThirty);
    assert.deepEqual(approvals.waiting(atNineThirty).map((a) => a.id), ["appr-older", "appr-newer"]);
  } finally {
    done();
  }
});
