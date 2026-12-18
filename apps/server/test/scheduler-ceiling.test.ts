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

const START = "2026-12-16T09:00:00.000Z";
const DAY_MS = 24 * 60 * 60 * 1000;

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-scheduler-ceiling-"));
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

const dailyInput = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 500,
  rule: "daily 09:00",
};

test("a daily schedule over the monthly ceiling gives an error and moves to the next day", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add(dailyInput);
    const dueAt = new Date(schedule.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt, 300);

    assert.deepEqual(result.started, []);
    assert.equal(result.errors.length, 1);
    assert.ok(result.errors[0].startsWith(`${schedule.title}: `));
    assert.match(result.errors[0], /monthly limit/);
    assert.deepEqual(jobs.list("running"), []);
    assert.deepEqual(jobs.list("needs-you"), []);

    const moved = schedules.get(schedule.id);
    assert.ok(moved);
    assert.equal(moved.lastJobId, null);
    assert.equal(Date.parse(moved.nextRunAt), dueAt.getTime() + DAY_MS);
    assert.deepEqual(schedules.due(dueAt.toISOString()), []);
  } finally {
    done();
  }
});

test("the same daily schedule under the ceiling starts one job waiting for a yes", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add(dailyInput);
    const dueAt = new Date(schedule.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt, 1000);

    assert.deepEqual(result.errors, []);
    assert.equal(result.started.length, 1);
    const job = jobs.get(result.started[0]);
    assert.ok(job);
    assert.equal(job.status, "needs-you");
    assert.equal(job.budgetPence, 500);
    assert.equal(schedules.get(schedule.id)?.lastJobId, job.id);

    const waiting = approvals.forJob(job.id);
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].state, "waiting");
  } finally {
    done();
  }
});

test("two due schedules with no budget both start", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const first = schedules.add({ ...dailyInput, title: "First task", budgetPence: 0 });
    const second = schedules.add({ ...dailyInput, title: "Second task", budgetPence: 0 });
    const dueAt = new Date(first.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt);

    assert.deepEqual(result.errors, []);
    assert.equal(result.started.length, 2);
    for (const id of result.started) {
      const job = jobs.get(id);
      assert.ok(job);
      assert.equal(job.status, "queued");
      assert.equal(job.budgetPence, 0);
    }
    assert.ok(schedules.get(first.id)?.lastJobId);
    assert.ok(schedules.get(second.id)?.lastJobId);
  } finally {
    done();
  }
});

test("a paused schedule does not start", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add({ ...dailyInput, budgetPence: 0 });
    schedules.pause(schedule.id, true);
    const dueAt = new Date(schedule.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt);

    assert.deepEqual(result, { started: [], errors: [] });
    assert.deepEqual(jobs.list("running"), []);
    const after = schedules.get(schedule.id);
    assert.ok(after);
    assert.equal(after.paused, true);
    assert.equal(after.lastJobId, null);
  } finally {
    done();
  }
});
