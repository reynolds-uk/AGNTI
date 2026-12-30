import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { attention } from "../src/attention/today.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = "2026-12-16T09:00:00.000Z";

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-attention-edges-"));
  let current = NOW;
  const clock = () => current;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock });
  const jobs = new JobStore(store.db, clock);
  const approvals = new ApprovalStore(store.db, clock);
  return {
    store,
    jobs,
    approvals,
    setNow: (iso: string) => {
      current = iso;
    },
    done: () => {
      try {
        store.close();
      } catch {
        // Already closed in the closed-record test.
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function insertJob(
  store: RecordStore,
  fields: {
    id: string;
    title?: string;
    status?: string;
    lane?: string;
    createdAt?: string;
    startedAt?: string | null;
    endedAt?: string | null;
  },
): void {
  store.db
    .prepare(
      `INSERT INTO jobs (id, title, lane, status, budget_pence, created_at, started_at, ended_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      fields.id,
      fields.title ?? "Job",
      fields.lane ?? "research",
      fields.status ?? "queued",
      0,
      fields.createdAt ?? NOW,
      fields.startedAt ?? null,
      fields.endedAt ?? null,
    );
}

function insertRawCommitment(
  store: RecordStore,
  text: string,
  importedAt: string,
): number {
  const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
  const result = store.db
    .prepare(
      `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, confidential)
       VALUES ('commitment', ?, 'said', ?, ?, ?, 0)`,
    )
    .run(text, sourceId, importedAt, importedAt);
  return Number(result.lastInsertRowid);
}

test("an empty record shows no approvals, jobs or promises", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(attention(store.db, NOW), {
      approvals: [],
      needsYou: [],
      failed: [],
      running: [],
      stuck: [],
      commitments: [],
    });
  } finally {
    done();
  }
});

test("a database with no record tables gives a plain error", () => {
  const db = new DatabaseSync(":memory:");
  try {
    assert.throws(() => attention(db, NOW), /no such table/);
  } finally {
    db.close();
  }
});

test("a missing or wrong-shaped database gives a plain TypeError", () => {
  for (const bad of [null, undefined, 42, "record", {}, []]) {
    assert.throws(() => attention(bad as never, NOW), TypeError);
  }
});

test("a closed record database gives a plain Error", () => {
  const { store, done } = open();
  store.close();
  try {
    assert.throws(() => attention(store.db, NOW), Error);
  } finally {
    done();
  }
});

test("a promise of exactly 20,000 characters is listed in full", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    const text = "a".repeat(20000);
    const saved = store.save({
      kind: "commitment",
      text,
      origin: "said",
      sourceId,
    });
    const result = attention(store.db, NOW);
    assert.deepEqual(result.commitments, [
      { id: saved.id, text, due: null },
    ]);
    assert.equal(result.commitments[0].text.length, 20000);
  } finally {
    done();
  }
});

test("a promise one character over 20,000 is refused and today still answers", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    assert.throws(
      () =>
        store.save({
          kind: "commitment",
          text: "a".repeat(20001),
          origin: "said",
          sourceId,
        }),
      /CHECK constraint failed/,
    );
    assert.deepEqual(attention(store.db, NOW).commitments, []);
  } finally {
    done();
  }
});

test("quotes, emoji and non-English letters stay intact in a promise and its date", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    const text = 'Send "café" notes 🚀 明日 by Friday';
    const saved = store.save({
      kind: "commitment",
      text,
      origin: "said",
      sourceId,
    });
    assert.deepEqual(attention(store.db, NOW).commitments, [
      { id: saved.id, text, due: "2026-12-18" },
    ]);
  } finally {
    done();
  }
});

test("quotes, emoji and non-English letters stay intact across every job list", () => {
  const { store, done } = open();
  try {
    const title = 'Café "quote" 🚀 研究';
    insertJob(store, { id: "ny", title, status: "needs-you" });
    insertJob(store, { id: "run", title, status: "queued" });
    insertJob(store, { id: "fail", title, status: "failed", endedAt: NOW });
    insertJob(store, {
      id: "slow",
      title,
      status: "running",
      startedAt: "2026-12-16T07:00:00.000Z",
    });

    const result = attention(store.db, NOW);
    assert.deepEqual(result.needsYou, [{ id: "ny", title }]);
    assert.deepEqual(result.running, [{ id: "run", title }]);
    assert.deepEqual(result.failed, [{ id: "fail", title, endedAt: NOW }]);
    assert.deepEqual(result.stuck, [{ id: "slow", title, minutes: 120 }]);
  } finally {
    done();
  }
});

test("names such as toString and __proto__ used as keys are listed normally", () => {
  const { store, approvals, done } = open();
  try {
    insertJob(store, {
      id: "__proto__",
      title: "toString",
      status: "running",
      startedAt: "2026-12-16T07:00:00.000Z",
    });
    insertJob(store, { id: "toString", title: "__proto__", status: "queued" });
    insertJob(store, { id: "constructor", title: "constructor", status: "needs-you" });
    approvals.create({
      id: "__proto__",
      jobId: "toString",
      amountPence: 100,
      reason: "Key names",
      expiresAt: "2026-12-17T09:00:00.000Z",
    });

    const result = attention(store.db, NOW);
    assert.deepEqual(result.stuck, [
      { id: "__proto__", title: "toString", minutes: 120 },
    ]);
    assert.deepEqual(result.running, [{ id: "toString", title: "__proto__" }]);
    assert.deepEqual(result.needsYou, [
      { id: "constructor", title: "constructor" },
    ]);
    assert.deepEqual(result.approvals, [
      {
        id: "__proto__",
        jobTitle: "__proto__",
        amountPence: 100,
        expiresAt: "2026-12-17T09:00:00.000Z",
      },
    ]);
  } finally {
    done();
  }
});

test("calling attention twice with the same record and time gives the same answer", () => {
  const { store, approvals, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    insertJob(store, { id: "ny", title: "Needs you", status: "needs-you" });
    insertJob(store, { id: "run", title: "Running", status: "queued" });
    insertJob(store, { id: "fail", title: "Failed", status: "failed", endedAt: NOW });
    approvals.create({
      id: "approval-1",
      jobId: "ny",
      amountPence: 250,
      reason: "Check prices",
      expiresAt: "2026-12-17T09:00:00.000Z",
    });
    store.save({
      kind: "commitment",
      text: "Call the builder on the 20th",
      origin: "said",
      sourceId,
    });

    const first = attention(store.db, NOW);
    const second = attention(store.db, NOW);
    assert.deepEqual(second, first);
  } finally {
    done();
  }
});

test("an approval expiring now or one second ago is left out and one second ahead is shown", () => {
  const { store, approvals, done } = open();
  try {
    insertJob(store, { id: "job-1", title: "Waiting job", status: "needs-you" });
    approvals.create({
      id: "exactly-now",
      jobId: "job-1",
      amountPence: 100,
      reason: "Now",
      expiresAt: NOW,
    });
    approvals.create({
      id: "one-second-ago",
      jobId: "job-1",
      amountPence: 100,
      reason: "Ago",
      expiresAt: "2026-12-16T08:59:59.000Z",
    });
    approvals.create({
      id: "one-second-ahead",
      jobId: "job-1",
      amountPence: 100,
      reason: "Ahead",
      expiresAt: "2026-12-16T09:00:01.000Z",
    });

    assert.deepEqual(
      attention(store.db, NOW).approvals.map((a) => a.id),
      ["one-second-ahead"],
    );
  } finally {
    done();
  }
});

test("an answered approval is left out even when its expiry is in the future", () => {
  const { store, approvals, done } = open();
  try {
    insertJob(store, { id: "job-1", title: "Waiting job", status: "needs-you" });
    approvals.create({
      id: "answered",
      jobId: "job-1",
      amountPence: 100,
      reason: "Answered",
      expiresAt: "2026-12-17T09:00:00.000Z",
    });
    approvals.answer("answered", "approve", "session");
    assert.deepEqual(attention(store.db, NOW).approvals, []);
  } finally {
    done();
  }
});

// Fault: approvals were filtered and ordered by comparing expires_at as text, so offset timestamps were kept, dropped or ordered wrongly.
test("approvals with time-zone offsets are compared and ordered by their moment", () => {
  const { store, approvals, done } = open();
  try {
    insertJob(store, { id: "job-1", title: "Waiting job", status: "needs-you" });
    const entries: [string, string][] = [
      ["now-offset", "2026-12-16T10:00:00+01:00"],
      ["past-offset", "2026-12-16T09:30:00+02:00"],
      ["earlier-future", "2026-12-16T11:15:00+02:00"],
      ["later-future", "2026-12-16T08:30:00-01:00"],
    ];
    for (const [id, expiresAt] of entries) {
      approvals.create({
        id,
        jobId: "job-1",
        amountPence: 100,
        reason: id,
        expiresAt,
      });
    }

    assert.deepEqual(
      attention(store.db, NOW).approvals.map((a) => a.id),
      ["earlier-future", "later-future"],
    );
  } finally {
    done();
  }
});

// Fault: failed jobs were cut off by comparing ended_at as text, so offset and unreadable times were kept or dropped wrongly.
test("failed jobs with offsets or unreadable times are judged by their moment", () => {
  const { store, done } = open();
  try {
    insertJob(store, {
      id: "recent-offset",
      status: "failed",
      endedAt: "2026-12-15T08:30:00-01:00",
    });
    insertJob(store, {
      id: "old-offset",
      status: "failed",
      endedAt: "2026-12-15T10:00:00+02:00",
    });
    insertJob(store, {
      id: "unreadable",
      status: "failed",
      endedAt: "not a date",
    });
    insertJob(store, {
      id: "recent",
      status: "failed",
      endedAt: "2026-12-16T08:00:00.000Z",
    });

    assert.deepEqual(
      attention(store.db, NOW).failed.map((j) => j.id),
      ["recent", "recent-offset"],
    );
  } finally {
    done();
  }
});

// Fault: an unreadable now value threw RangeError from the 24-hour cutoff and from due dates instead of answering safely.
test("an unreadable or wrong-type now value still gives a safe answer", () => {
  const { store, approvals, setNow, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    insertJob(store, { id: "run", title: "Running", status: "queued" });
    insertJob(store, { id: "ny", title: "Needs you", status: "needs-you" });
    insertJob(store, {
      id: "fail",
      title: "Failed",
      status: "failed",
      endedAt: NOW,
    });
    approvals.create({
      id: "approval-1",
      jobId: "ny",
      amountPence: 100,
      reason: "Future",
      expiresAt: "2026-12-17T09:00:00.000Z",
    });
    setNow(NOW);
    const saved = store.save({
      kind: "commitment",
      text: "Send the draft tomorrow",
      origin: "said",
      sourceId,
    });

    for (const bad of ["not a date", "", null, undefined, 42, {}, []]) {
      const result = attention(store.db, bad as never);
      assert.deepEqual(result.approvals, []);
      assert.deepEqual(result.failed, []);
      assert.deepEqual(result.stuck, []);
      assert.deepEqual(result.running, [{ id: "run", title: "Running" }]);
      assert.deepEqual(result.needsYou, [{ id: "ny", title: "Needs you" }]);
      assert.deepEqual(result.commitments, [
        { id: saved.id, text: "Send the draft tomorrow", due: "2026-12-17" },
      ]);
    }
  } finally {
    done();
  }
});

// Fault: a time just past the largest representable Date made the cutoff throw RangeError.
test("the largest representable time is accepted and one millisecond past it answers safely", () => {
  const { store, done } = open();
  try {
    const largest = new Date(8640000000000000).toISOString();
    assert.equal(attention(store.db, largest).approvals.length, 0);
    const past = attention(store.db, "+275760-09-13T00:00:00.001Z");
    assert.deepEqual(past, {
      approvals: [],
      needsYou: [],
      failed: [],
      running: [],
      stuck: [],
      commitments: [],
    });
  } finally {
    done();
  }
});

test("a job with no optional fields still lists with plain text", () => {
  const { store, jobs, done } = open();
  try {
    jobs.create({
      id: "plain",
      title: "Plain job",
      lane: "build",
      budgetPence: 0,
    });
    assert.deepEqual(attention(store.db, NOW).running, [
      { id: "plain", title: "Plain job" },
    ]);
  } finally {
    done();
  }
});

test("a running job with a malformed started_at is listed as running, not stuck", () => {
  const { store, done } = open();
  try {
    insertJob(store, {
      id: "bad-start",
      title: "Bad start",
      status: "running",
      startedAt: "not a date",
    });
    const result = attention(store.db, NOW);
    assert.deepEqual(result.stuck, []);
    assert.deepEqual(result.running, [
      { id: "bad-start", title: "Bad start" },
    ]);
  } finally {
    done();
  }
});

test("a promise with a malformed saved time still gets a date from today", () => {
  const { store, done } = open();
  try {
    const id = insertRawCommitment(store, "Pay the rent today", "not a time");
    assert.deepEqual(attention(store.db, NOW).commitments, [
      { id, text: "Pay the rent today", due: "2026-12-16" },
    ]);
  } finally {
    done();
  }
});

test("a promise saved one second before, at and after midnight follows the saved local day", () => {
  const { store, setNow, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    setNow("2026-12-23T23:59:59.000Z");
    const before = store.save({
      kind: "commitment",
      text: "Call today",
      origin: "said",
      sourceId,
    });
    setNow("2026-12-24T00:00:00.000Z");
    const exact = store.save({
      kind: "commitment",
      text: "Call today",
      origin: "said",
      sourceId,
    });
    setNow("2026-12-24T00:00:01.000Z");
    const after = store.save({
      kind: "commitment",
      text: "Call today",
      origin: "said",
      sourceId,
    });

    const result = attention(store.db, "2026-12-24T00:00:00.000Z");
    assert.deepEqual(
      result.commitments.map((c) => ({ id: c.id, due: c.due })),
      [
        { id: before.id, due: "2026-12-23" },
        { id: after.id, due: "2026-12-24" },
        { id: exact.id, due: "2026-12-24" },
      ],
    );
  } finally {
    done();
  }
});

test("a promise with no due date is listed after dated promises", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    const undated = store.save({
      kind: "commitment",
      text: "Think about the garden",
      origin: "said",
      sourceId,
    });
    const dated = store.save({
      kind: "commitment",
      text: "Book the room tomorrow",
      origin: "said",
      sourceId,
    });
    assert.deepEqual(attention(store.db, NOW).commitments, [
      { id: dated.id, text: "Book the room tomorrow", due: "2026-12-17" },
      { id: undated.id, text: "Think about the garden", due: null },
    ]);
  } finally {
    done();
  }
});

test("a thousand open jobs are all listed newest first", () => {
  const { store, done } = open();
  try {
    store.db.exec("BEGIN");
    try {
      const insert = store.db.prepare(
        `INSERT INTO jobs (id, title, lane, status, budget_pence, created_at)
         VALUES (?, ?, 'research', 'queued', 0, ?)`,
      );
      for (let i = 0; i < 1000; i++) {
        insert.run(`job-${i}`, `Job ${i}`, NOW);
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const running = attention(store.db, NOW).running;
    assert.equal(running.length, 1000);
    assert.equal(running[0].id, "job-999");
    assert.equal(running[999].id, "job-0");
  } finally {
    done();
  }
});

test("a thousand open promises keep only the ten newest", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    const base = Date.parse("2026-12-16T08:00:00.000Z");
    const ids: number[] = [];
    store.db.exec("BEGIN");
    try {
      const insert = store.db.prepare(
        `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, confidential)
         VALUES ('commitment', ?, 'said', ?, ?, ?, 0)`,
      );
      for (let i = 0; i < 1000; i++) {
        const at = new Date(base + i * 1000).toISOString();
        const result = insert.run(`Promise ${i}`, sourceId, at, at);
        ids.push(Number(result.lastInsertRowid));
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const commitments = attention(store.db, NOW).commitments;
    assert.equal(commitments.length, 10);
    assert.deepEqual(
      commitments.map((c) => c.id),
      ids.slice(-10).reverse(),
    );
  } finally {
    done();
  }
});

test("a promise superseded after it was listed drops out and its replacement appears", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    const old = store.save({
      kind: "commitment",
      text: "Send the old plan tomorrow",
      origin: "said",
      sourceId,
    });
    assert.deepEqual(attention(store.db, NOW).commitments, [
      { id: old.id, text: "Send the old plan tomorrow", due: "2026-12-17" },
    ]);

    const replacement = store.supersede(old.id, {
      kind: "commitment",
      text: "Send the new plan tomorrow",
      origin: "said",
      sourceId,
    });
    assert.deepEqual(attention(store.db, NOW).commitments, [
      {
        id: replacement.id,
        text: "Send the new plan tomorrow",
        due: "2026-12-17",
      },
    ]);
  } finally {
    done();
  }
});

test("a promise retracted after it was listed drops out", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    const saved = store.save({
      kind: "commitment",
      text: "Call the bank tomorrow",
      origin: "said",
      sourceId,
    });
    assert.equal(attention(store.db, NOW).commitments.length, 1);
    assert.equal(store.retract(saved.id, 60), true);
    assert.deepEqual(attention(store.db, NOW).commitments, []);
  } finally {
    done();
  }
});

test("times across the spring clock change keep a full day, elapsed minutes and saved dates", () => {
  const { store, setNow, done } = open();
  try {
    const nowIso = "2026-03-29T04:00:00.000Z";
    insertJob(store, {
      id: "within",
      status: "failed",
      endedAt: "2026-03-28T05:00:00.000Z",
    });
    insertJob(store, {
      id: "exactly-day",
      status: "failed",
      endedAt: "2026-03-28T04:00:00.000Z",
    });
    insertJob(store, {
      id: "outside",
      status: "failed",
      endedAt: "2026-03-28T03:59:59.000Z",
    });
    insertJob(store, {
      id: "across-change",
      title: "Across change",
      status: "running",
      startedAt: "2026-03-28T22:00:00.000Z",
    });

    const sourceId = store.addSource({ kind: "conversation", title: "Edge chat" });
    setNow("2026-03-28T23:30:00.000Z");
    const beforeChange = store.save({
      kind: "commitment",
      text: "Send today",
      origin: "said",
      sourceId,
    });
    setNow("2026-03-29T00:30:00.000Z");
    const beforeJump = store.save({
      kind: "commitment",
      text: "Send tomorrow",
      origin: "said",
      sourceId,
    });
    setNow("2026-03-29T01:30:00.000Z");
    const afterJump = store.save({
      kind: "commitment",
      text: "Send today",
      origin: "said",
      sourceId,
    });

    const result = attention(store.db, nowIso);
    assert.deepEqual(
      result.failed.map((j) => j.id),
      ["within", "exactly-day"],
    );
    assert.deepEqual(result.stuck, [
      { id: "across-change", title: "Across change", minutes: 360 },
    ]);
    assert.deepEqual(
      result.commitments.map((c) => ({ id: c.id, due: c.due })),
      [
        { id: beforeChange.id, due: "2026-03-28" },
        { id: afterJump.id, due: "2026-03-29" },
        { id: beforeJump.id, due: "2026-03-30" },
      ],
    );
  } finally {
    done();
  }
});
