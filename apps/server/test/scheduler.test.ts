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

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-scheduler-"));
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

const input = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 0,
  rule: "every 2h",
};

test("a due schedule with no budget starts a queued job", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    const dueAt = new Date(schedule.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt);

    assert.deepEqual(result, { started: [result.started[0]], errors: [] });
    assert.equal(result.started.length, 1);
    const job = jobs.get(result.started[0]);
    assert.ok(job);
    assert.equal(job.status, "queued");
    assert.equal(job.title, input.title);
    assert.equal(job.lane, input.lane);
    assert.equal(job.ask, input.ask);
    assert.equal(job.budgetPence, 0);
    assert.deepEqual(approvals.forJob(job.id), []);
    assert.equal(schedules.get(schedule.id)?.lastJobId, job.id);
  } finally {
    done();
  }
});

test("a due schedule with a budget waits for a yes with one approval", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add({ ...input, budgetPence: 500 });
    const dueAt = new Date(schedule.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt);

    assert.equal(result.errors.length, 0);
    assert.equal(result.started.length, 1);
    const job = jobs.get(result.started[0]);
    assert.ok(job);
    assert.equal(job.status, "needs-you");
    assert.equal(job.budgetPence, 500);
    assert.equal(job.lastStep, "Waiting for your yes to spend");
    assert.equal(schedules.get(schedule.id)?.lastJobId, job.id);

    const waiting = approvals.forJob(job.id);
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].id, `${job.id}-spend`);
    assert.equal(waiting[0].amountPence, 500);
    assert.equal(waiting[0].state, "waiting");
  } finally {
    done();
  }
});

test("a schedule that is not due starts nothing", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    const before = new Date(Date.parse(schedule.nextRunAt) - 1000);
    const result = runDue({ schedules, jobs, approvals }, before);

    assert.deepEqual(result, { started: [], errors: [] });
    assert.deepEqual(jobs.list("running"), []);
    assert.equal(schedules.get(schedule.id)?.lastJobId, null);
  } finally {
    done();
  }
});

test("running twice at the same time starts one job", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    const dueAt = new Date(schedule.nextRunAt);
    const first = runDue({ schedules, jobs, approvals }, dueAt);
    const second = runDue({ schedules, jobs, approvals }, dueAt);

    assert.equal(first.started.length, 1);
    assert.deepEqual(second, { started: [], errors: [] });
    assert.equal(jobs.list("running").length, 1);
    assert.equal(schedules.get(schedule.id)?.lastJobId, first.started[0]);
  } finally {
    done();
  }
});

test("a failed start is an error and moves the schedule on", () => {
  const { jobs, approvals, schedules, done } = open();
  try {
    const schedule = schedules.add({ ...input, budgetPence: 500 });
    const dueAt = new Date(schedule.nextRunAt);
    const result = runDue({ schedules, jobs, approvals }, dueAt, 0);

    assert.deepEqual(result.started, []);
    assert.equal(result.errors.length, 1);
    assert.ok(result.errors[0].startsWith(`${schedule.title}: `));
    assert.match(result.errors[0], /monthly limit/);
    assert.deepEqual(jobs.list("running"), []);

    const moved = schedules.get(schedule.id);
    assert.ok(moved);
    assert.equal(moved.lastJobId, null);
    assert.ok(Date.parse(moved.nextRunAt) > dueAt.getTime());
    assert.deepEqual(schedules.due(dueAt.toISOString()), []);
    assert.deepEqual(runDue({ schedules, jobs, approvals }, dueAt, 0), { started: [], errors: [] });
  } finally {
    done();
  }
});
