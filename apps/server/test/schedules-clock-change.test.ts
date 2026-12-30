import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import { runDue } from "../src/jobs/scheduler.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const START = "2027-03-27T00:00:00.000Z";

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-clock-change-"));
  let now = START;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: () => now });
  const jobs = new JobStore(store.db, () => now);
  const approvals = new ApprovalStore(store.db, () => now);
  const schedules = new ScheduleStore(store.db, () => now);
  return {
    jobs,
    approvals,
    schedules,
    setNow: (value: string) => { now = value; },
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const base = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 0,
};

test("daily 06:30 keeps UK wall-clock time across 28th March", () => {
  const { jobs, approvals, schedules, setNow, done } = open();
  try {
    setNow("2027-03-27T05:00:00.000Z");
    const schedule = schedules.add({ ...base, rule: "daily 06:30" });
    assert.equal(schedule.nextRunAt, "2027-03-27T06:30:00.000Z");

    const first = runDue({ schedules, jobs, approvals }, new Date("2027-03-27T06:30:00.000Z"));
    assert.equal(first.started.length, 1);
    const afterFirst = schedules.get(schedule.id);
    assert.ok(afterFirst);
    assert.equal(afterFirst.nextRunAt, "2027-03-28T05:30:00.000Z");

    assert.deepEqual(schedules.due("2027-03-28T05:29:59.999Z"), []);
    const second = runDue({ schedules, jobs, approvals }, new Date("2027-03-28T05:30:00.000Z"));
    assert.equal(second.started.length, 1);
    const afterSecond = schedules.get(schedule.id);
    assert.ok(afterSecond);
    assert.equal(afterSecond.nextRunAt, "2027-03-29T05:30:00.000Z");
  } finally {
    done();
  }
});

test("daily 01:30 skips 28th March when 01:30 does not exist", () => {
  const { jobs, approvals, schedules, setNow, done } = open();
  try {
    setNow("2027-03-27T00:00:00.000Z");
    const schedule = schedules.add({ ...base, rule: "daily 01:30" });
    assert.equal(schedule.nextRunAt, "2027-03-27T01:30:00.000Z");

    const before = runDue({ schedules, jobs, approvals }, new Date("2027-03-27T01:30:00.000Z"));
    assert.equal(before.started.length, 1);

    // On 28th March the UK clocks jump from 00:59 GMT to 02:00 BST, so 01:30 does
    // not exist that day. The code finds no matching minute on the 28th, so it
    // runs zero times that day and next runs on the 29th at 01:30 BST (00:30 UTC).
    const moved = schedules.get(schedule.id);
    assert.ok(moved);
    assert.equal(moved.nextRunAt, "2027-03-29T00:30:00.000Z");
    assert.deepEqual(schedules.due("2027-03-28T23:59:59.999Z"), []);
    const skipped = runDue({ schedules, jobs, approvals }, new Date("2027-03-28T12:00:00.000Z"));
    assert.deepEqual(skipped, { started: [], errors: [] });

    const next = runDue({ schedules, jobs, approvals }, new Date("2027-03-29T00:30:00.000Z"));
    assert.equal(next.started.length, 1);
  } finally {
    done();
  }
});

test("daily 01:30 runs once on 31st October, at the first 01:30", () => {
  const { jobs, approvals, schedules, setNow, done } = open();
  try {
    setNow("2027-10-30T00:00:00.000Z");
    const schedule = schedules.add({ ...base, rule: "daily 01:30" });
    assert.equal(schedule.nextRunAt, "2027-10-30T00:30:00.000Z");

    const first = runDue({ schedules, jobs, approvals }, new Date("2027-10-30T00:30:00.000Z"));
    assert.equal(first.started.length, 1);
    const afterFirst = schedules.get(schedule.id);
    assert.ok(afterFirst);
    assert.equal(afterFirst.nextRunAt, "2027-10-31T00:30:00.000Z");

    // 31st October has 01:30 twice: first 01:30 BST (00:30 UTC), then 01:30 GMT
    // (01:30 UTC). It runs at the first only.
    const bst = runDue({ schedules, jobs, approvals }, new Date("2027-10-31T00:30:00.000Z"));
    assert.equal(bst.started.length, 1);
    const afterBst = schedules.get(schedule.id);
    assert.ok(afterBst);
    assert.equal(afterBst.nextRunAt, "2027-11-01T01:30:00.000Z");

    const gmt = runDue({ schedules, jobs, approvals }, new Date("2027-10-31T01:30:00.000Z"));
    assert.equal(gmt.started.length, 0);
  } finally {
    done();
  }
});

test("every 2h across 28th March keeps 2 real hours between runs", () => {
  const { jobs, approvals, schedules, setNow, done } = open();
  try {
    setNow("2027-03-27T20:00:00.000Z");
    const schedule = schedules.add({ ...base, rule: "every 2h" });
    assert.equal(schedule.nextRunAt, "2027-03-27T22:00:00.000Z");

    const runs: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const current = schedules.get(schedule.id);
      assert.ok(current);
      const at = Date.parse(current.nextRunAt);
      runs.push(at);
      const result = runDue({ schedules, jobs, approvals }, new Date(at));
      assert.equal(result.started.length, 1);
    }

    assert.deepEqual(
      runs.map((at) => new Date(at).toISOString()),
      [
        "2027-03-27T22:00:00.000Z",
        "2027-03-28T00:00:00.000Z",
        "2027-03-28T02:00:00.000Z",
        "2027-03-28T04:00:00.000Z",
        "2027-03-28T06:00:00.000Z",
        "2027-03-28T08:00:00.000Z",
      ],
    );
    const gapsHours = runs.slice(1).map((at, i) => (at - runs[i]) / 3_600_000);
    assert.deepEqual(gapsHours, [2, 2, 2, 2, 2]);
  } finally {
    done();
  }
});
