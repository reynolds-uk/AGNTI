import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import { briefFromRecord } from "../src/brief/from-record.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const QUIET = {
  headline: "Nothing needs you this morning.",
  sections: [],
};

function open(prefix = "agnti-brief-edges-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const time = { value: Date.parse("2026-12-16T09:00:00Z") };
  const clock = () => new Date(time.value).toISOString();
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock });
  const jobs = new JobStore(store.db, clock);
  const approvals = new ApprovalStore(store.db, clock);
  const schedules = new ScheduleStore(store.db, clock);
  const at = (iso: string) => {
    time.value = Date.parse(iso);
  };
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, approvals, schedules, at, done };
}

function addSource(store: RecordStore): number {
  return store.addSource({ kind: "conversation", title: "Planning notes" });
}

function finishJob(
  jobs: JobStore,
  id: string,
  title: string,
  status: "passed" | "failed" | "stopped" = "passed",
  verdict: string | null = "done",
) {
  jobs.create({ id, title, lane: "build", budgetPence: 100 });
  jobs.start(id);
  jobs.finish(id, status, verdict);
}

test("an empty record gives the quiet morning brief", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(
      briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z")),
      QUIET,
    );
  } finally {
    done();
  }
});

test("a commitment at the largest record text length is quoted and one more character is refused", () => {
  const { store, done } = open();
  try {
    const sourceId = addSource(store);
    const exactText = "Pay today " + "x".repeat(20_000 - "Pay today ".length);
    assert.equal(exactText.length, 20_000);
    store.save({
      kind: "commitment",
      text: exactText,
      origin: "said",
      sourceId,
    });

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.deepEqual(brief.sections, [{ title: "Due today", lines: [exactText] }]);

    const tooLong = "Pay today " + "x".repeat(20_000 - "Pay today ".length + 1);
    assert.equal(tooLong.length, 20_001);
    assert.throws(
      () => store.save({ kind: "commitment", text: tooLong, origin: "said", sourceId }),
      /CHECK|constraint|length/i,
    );
    assert.deepEqual(
      briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z")),
      brief,
    );
  } finally {
    done();
  }
});

test("the largest representable date gives a quiet brief and one millisecond past is refused", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(
      briefFromRecord(store.db, new Date(8640000000000000)),
      QUIET,
    );
    assert.throws(
      () => briefFromRecord(store.db, new Date(8640000000000001)),
      Error,
    );
  } finally {
    done();
  }
});

test("a commitment is dated from the day it was saved, not the day the brief is read", () => {
  // Fault: the brief worked out a commitment's due date from the day it was read, so a promise saved for the 20th vanished as future-dated after the 20th instead of showing as overdue.
  const { store, at, done } = open();
  try {
    const sourceId = addSource(store);
    at("2026-12-16T09:00:00Z");
    store.save({
      kind: "commitment",
      text: "Pay the deposit by the 20th",
      origin: "said",
      sourceId,
    });
    at("2026-12-22T09:00:00Z");
    store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId,
    });

    const brief = briefFromRecord(store.db, new Date("2026-12-23T09:00:00Z"));
    assert.deepEqual(brief.sections, [
      {
        title: "Overdue",
        lines: ["Pay the deposit by the 20th", "Send the invoice today"],
      },
    ]);
    assert.equal(brief.headline, "2 things need you this morning.");
  } finally {
    done();
  }
});

test("only superseded commitments leave the brief quiet", () => {
  const { store, at, done } = open();
  try {
    const sourceId = addSource(store);
    at("2026-12-16T08:00:00Z");
    const oldItem = store.save({
      kind: "commitment",
      text: "Old promise today",
      origin: "said",
      sourceId,
    });
    at("2026-12-16T09:00:00Z");
    store.supersede(oldItem.id, {
      kind: "commitment",
      text: "Replacement promise",
      origin: "said",
      sourceId,
    });

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.deepEqual(brief, QUIET);
    assert.equal(JSON.stringify(brief).includes("Old promise"), false);
  } finally {
    done();
  }
});

test("a confidential commitment is never quoted in the brief", () => {
  const { store, at, done } = open();
  try {
    const sourceId = addSource(store);
    at("2026-12-16T09:00:00Z");
    store.save({
      kind: "commitment",
      text: "Pay the solicitor today",
      origin: "said",
      sourceId,
      confidential: true,
    });
    store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId,
    });

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.equal(JSON.stringify(brief).includes("Pay the solicitor"), false);
    assert.deepEqual(brief.sections, [
      { title: "Due today", lines: ["Send the invoice today"] },
    ]);
    assert.equal(brief.headline, "1 thing needs you this morning.");
  } finally {
    done();
  }
});

test("a commitment from a project that no longer exists is still named in the brief", () => {
  const { store, at, done } = open();
  try {
    at("2026-12-16T08:00:00Z");
    const projectId = store.addProject("Garden room", "personal");
    const sourceId = addSource(store);
    at("2026-12-16T09:00:00Z");
    store.save({
      kind: "commitment",
      text: "Order the seeds today",
      origin: "said",
      sourceId,
      projectId,
    });
    store.db.exec("PRAGMA foreign_keys = OFF");
    try {
      store.db.prepare("DELETE FROM projects WHERE id = ?").run(projectId);
    } finally {
      store.db.exec("PRAGMA foreign_keys = ON");
    }
    const count = store.db
      .prepare("SELECT COUNT(*) AS n FROM projects WHERE id = ?")
      .get(projectId) as { n: number };
    assert.equal(Number(count.n), 0);

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.deepEqual(brief.sections, [
      { title: "Due today", lines: ["Order the seeds today"] },
    ]);
  } finally {
    done();
  }
});

test("an item with no text is refused and a blank commitment is left out of the brief", () => {
  const { store, done } = open();
  try {
    const sourceId = addSource(store);
    assert.throws(
      () => store.save({ kind: "commitment", text: "", origin: "said", sourceId }),
      /CHECK|constraint|length/i,
    );
    const blank = store.save({
      kind: "commitment",
      text: "   ",
      origin: "said",
      sourceId,
    });
    assert.equal(blank.text, "   ");

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.deepEqual(brief, QUIET);
  } finally {
    done();
  }
});

test("five thousand items give a brief with only the ten newest dated commitments", () => {
  const { store, done } = open();
  try {
    const sourceId = addSource(store);
    store.db.exec("BEGIN IMMEDIATE");
    try {
      for (let i = 0; i < 5000; i++) {
        store.save({
          kind: "commitment",
          text: i >= 4990 ? `Commitment ${i} today` : `Commitment ${i}`,
          origin: "said",
          sourceId,
        });
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.equal(brief.headline, "10 things need you this morning.");
    assert.equal(brief.sections.length, 1);
    assert.equal(brief.sections[0].title, "Due today");
    assert.equal(brief.sections[0].lines.length, 10);
    assert.equal(brief.sections[0].lines[0], "Commitment 4999 today");
    assert.equal(brief.sections[0].lines[9], "Commitment 4990 today");
  } finally {
    done();
  }
});

test("titles named __proto__ and toString pass through as plain text without changing objects", () => {
  const { store, jobs, schedules, at, done } = open();
  try {
    const sourceId = addSource(store);
    at("2026-12-16T09:00:00Z");
    finishJob(jobs, "proto-job", "__proto__");
    const schedule = schedules.add({
      title: "toString",
      lane: "research",
      ask: "Check the notes",
      budgetPence: 100,
      rule: "every 2h",
    });
    jobs.create({
      id: "toString-job",
      title: "Schedule run",
      lane: "research",
      budgetPence: 100,
    });
    schedules.ran(schedule.id, "toString-job", new Date("2026-12-16T09:30:00Z"));
    store.save({
      kind: "commitment",
      text: "Pay __proto__ today",
      origin: "said",
      sourceId,
    });

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.deepEqual(brief.sections, [
      { title: "Finished since yesterday", lines: ["__proto__: passed"] },
      { title: "Ran by schedule", lines: ["toString: queued"] },
      { title: "Due today", lines: ["Pay __proto__ today"] },
    ]);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.getPrototypeOf(brief), Object.prototype);
  } finally {
    done();
  }
});

test("quotes, emoji and non-English letters keep their exact words in the brief", () => {
  const { store, jobs, schedules, at, done } = open();
  try {
    const sourceId = addSource(store);
    const jobTitle = `Finish "quote" and 'single' 🚀 Café 日本語 Привет`;
    const scheduleTitle = `Schedule "emoji" ☕ 日本語`;
    const commitmentText = `Send "café" 🚀 日本語 Привет today`;
    at("2026-12-16T09:00:00Z");
    finishJob(jobs, "unicode-job", jobTitle);
    const schedule = schedules.add({
      title: scheduleTitle,
      lane: "research",
      ask: "Check the notes",
      budgetPence: 100,
      rule: "every 2h",
    });
    jobs.create({
      id: "unicode-schedule-job",
      title: "Scheduled run",
      lane: "research",
      budgetPence: 100,
    });
    schedules.ran(
      schedule.id,
      "unicode-schedule-job",
      new Date("2026-12-16T09:30:00Z"),
    );
    store.save({
      kind: "commitment",
      text: commitmentText,
      origin: "said",
      sourceId,
    });

    const brief = briefFromRecord(store.db, new Date("2026-12-16T12:00:00Z"));
    assert.deepEqual(brief.sections, [
      { title: "Finished since yesterday", lines: [`${jobTitle}: passed`] },
      { title: "Ran by schedule", lines: [`${scheduleTitle}: queued`] },
      { title: "Due today", lines: [commitmentText] },
    ]);
  } finally {
    done();
  }
});

test("calling the brief twice with the same date gives the same answer", () => {
  const { store, jobs, approvals, schedules, at, done } = open();
  try {
    const sourceId = addSource(store);
    at("2026-12-16T08:00:00Z");
    finishJob(jobs, "repeat-job", "Repeat check", "failed", "tests failed; lint");
    jobs.create({
      id: "approval-job",
      title: "Printer paper",
      lane: "build",
      budgetPence: 100,
    });
    approvals.create({
      id: "repeat-approval",
      jobId: "approval-job",
      amountPence: 500,
      reason: "Paper",
      expiresAt: "2026-12-16T18:00:00Z",
    });
    const schedule = schedules.add({
      title: "Daily check",
      lane: "research",
      ask: "Check the notes",
      budgetPence: 100,
      rule: "every 2h",
    });
    jobs.create({
      id: "daily-job",
      title: "Daily run",
      lane: "research",
      budgetPence: 100,
    });
    schedules.ran(schedule.id, "daily-job", new Date("2026-12-16T08:30:00Z"));
    store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId,
    });
    store.save({
      kind: "commitment",
      text: "Future plan by the 30th",
      origin: "said",
      sourceId,
    });

    const now = new Date("2026-12-16T12:00:00Z");
    const first = briefFromRecord(store.db, now);
    const second = briefFromRecord(store.db, now);
    assert.deepEqual(second, first);
  } finally {
    done();
  }
});

test("a job exactly at the start of the day window is named and one millisecond either side is not", () => {
  const { store, jobs, at, done } = open();
  try {
    at("2026-12-16T08:59:59.999Z");
    finishJob(jobs, "just-before", "Just before");
    at("2026-12-16T09:00:00.000Z");
    finishJob(jobs, "at-cutoff", "At cutoff");
    at("2026-12-17T09:00:00.001Z");
    finishJob(jobs, "just-after", "Just after");

    const brief = briefFromRecord(store.db, new Date("2026-12-17T09:00:00.000Z"));
    assert.deepEqual(brief.sections, [
      { title: "Finished since yesterday", lines: ["At cutoff: passed"] },
    ]);
  } finally {
    done();
  }
});

test("only waiting unexpired approvals appear in the brief", () => {
  const { store, jobs, approvals, at, done } = open();
  try {
    at("2026-12-17T08:00:00Z");
    jobs.create({
      id: "waiting-job",
      title: "Printer paper",
      lane: "build",
      budgetPence: 100,
    });
    jobs.create({
      id: "expired-job",
      title: "Old order",
      lane: "build",
      budgetPence: 100,
    });
    jobs.create({
      id: "answered-job",
      title: "Answered order",
      lane: "build",
      budgetPence: 100,
    });
    approvals.create({
      id: "waiting-approval",
      jobId: "waiting-job",
      amountPence: 500,
      reason: "Paper",
      expiresAt: "2026-12-17T10:00:00Z",
    });
    approvals.create({
      id: "expired-approval",
      jobId: "expired-job",
      amountPence: 700,
      reason: "Old paper",
      expiresAt: "2026-12-17T08:30:00Z",
    });
    approvals.create({
      id: "answered-approval",
      jobId: "answered-job",
      amountPence: 900,
      reason: "New paper",
      expiresAt: "2026-12-17T11:00:00Z",
    });
    approvals.answer("answered-approval", "approve", "session");

    const brief = briefFromRecord(store.db, new Date("2026-12-17T09:00:00Z"));
    assert.deepEqual(brief.sections, [
      { title: "Needs your yes", lines: ["£5.00 for Printer paper, by 10:00"] },
    ]);
    assert.equal(brief.headline, "1 thing needs you this morning.");
  } finally {
    done();
  }
});

test("wrong database argument shapes are refused with an error instead of a fake brief", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  for (const bad of [null, undefined, [], {}, "record", 42]) {
    assert.throws(() => briefFromRecord(bad as never, now), Error);
  }
});

test("a wrong or invalid brief date is refused with an error", () => {
  const { store, done } = open();
  try {
    for (const bad of [
      new Date("not a date"),
      null,
      undefined,
      "2026-12-16T12:00:00Z",
      42,
      {},
    ]) {
      assert.throws(() => briefFromRecord(store.db, bad as never), Error);
    }
  } finally {
    done();
  }
});

test("a database without the record tables is refused with an error", () => {
  const db = new DatabaseSync(":memory:");
  try {
    assert.throws(
      () => briefFromRecord(db, new Date("2026-12-16T12:00:00Z")),
      Error,
    );
  } finally {
    db.close();
  }
});

test("rows with missing fields from a damaged record do not throw", () => {
  const fakeDb = {
    prepare() {
      return {
        all() {
          return [{}];
        },
      };
    },
  } as never;

  const brief = briefFromRecord(fakeDb, new Date("2026-12-16T12:00:00Z"));
  assert.equal(typeof brief.headline, "string");
  assert.ok(Array.isArray(brief.sections));
  for (const section of brief.sections) {
    assert.equal(typeof section.title, "string");
    for (const line of section.lines) {
      assert.equal(typeof line, "string");
    }
  }
});

test("rows with wrong value types from a damaged record become plain strings", () => {
  const row = {
    id: 7,
    title: 42,
    status: false,
    ended_at: "2026-12-16T10:00:00.000Z",
    verdict: null,
    text: 123,
    imported_at: null,
    job_title: undefined,
    amount_pence: "500",
    expires_at: "not a date",
    started_at: null,
  };
  const fakeDb = {
    prepare() {
      return {
        all() {
          return [row];
        },
      };
    },
  } as never;

  const brief = briefFromRecord(fakeDb, new Date("2026-12-16T12:00:00Z"));
  assert.equal(typeof brief.headline, "string");
  assert.ok(Array.isArray(brief.sections));
  for (const section of brief.sections) {
    assert.equal(typeof section.title, "string");
    for (const line of section.lines) {
      assert.equal(typeof line, "string");
    }
  }
});
