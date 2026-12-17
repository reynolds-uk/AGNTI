import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-schedules-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const schedules = new ScheduleStore(store.db, clock());
  return {
    store,
    jobs,
    schedules,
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
  budgetPence: 500,
  rule: "every 2h",
};

test("add saves a schedule and list puts the soonest first", () => {
  const { schedules, done } = open();
  try {
    const daily = schedules.add({ ...input, title: "Daily research", rule: "daily 06:30" });
    const frequent = schedules.add(input);
    assert.equal(daily.title, "Daily research");
    assert.equal(daily.lane, "research");
    assert.equal(daily.ask, input.ask);
    assert.equal(daily.budgetPence, 500);
    assert.equal(daily.lastJobId, null);
    assert.equal(daily.paused, false);
    assert.equal(daily.endedAt, null);
    assert.ok(daily.createdAt);
    assert.ok(Date.parse(daily.nextRunAt) > Date.parse(daily.createdAt));
    assert.deepEqual(schedules.get(daily.id), daily);
    assert.deepEqual(schedules.list().map((schedule) => schedule.id), [frequent.id, daily.id]);
  } finally {
    done();
  }
});

test("a bad rule is refused", () => {
  const { schedules, done } = open();
  try {
    assert.throws(
      () => schedules.add({ ...input, rule: "whenever" }),
      /Write a schedule as/,
    );
    assert.deepEqual(schedules.list(), []);
  } finally {
    done();
  }
});

test("due is empty before the next run and includes it at and after that time", () => {
  const { schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    const runAt = Date.parse(schedule.nextRunAt);
    const before = new Date(runAt - 1000).toISOString();
    const after = new Date(runAt + 1000).toISOString();
    assert.deepEqual(schedules.due(before), []);
    assert.deepEqual(schedules.due(schedule.nextRunAt).map((item) => item.id), [schedule.id]);
    assert.deepEqual(schedules.due(after).map((item) => item.id), [schedule.id]);
  } finally {
    done();
  }
});

test("ran records the job and moves the next run", () => {
  const { schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    const ranAt = new Date("2026-12-16T10:15:00.000Z");
    const updated = schedules.ran(schedule.id, "job-1", ranAt);
    assert.equal(updated.lastJobId, "job-1");
    assert.equal(updated.nextRunAt, "2026-12-16T12:00:00.000Z");
    assert.notEqual(updated.nextRunAt, schedule.nextRunAt);
    assert.deepEqual(schedules.get(schedule.id), updated);
  } finally {
    done();
  }
});

test("pause hides a schedule from due until it is resumed", () => {
  const { schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    assert.equal(schedules.pause(schedule.id, true).paused, true);
    assert.deepEqual(schedules.due(schedule.nextRunAt), []);
    assert.deepEqual(schedules.list().map((item) => item.id), [schedule.id]);
    assert.equal(schedules.pause(schedule.id, false).paused, false);
    assert.deepEqual(schedules.due(schedule.nextRunAt).map((item) => item.id), [schedule.id]);
  } finally {
    done();
  }
});

test("end hides a schedule from list and stops it being paused or run", () => {
  const { schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    const ended = schedules.end(schedule.id);
    assert.ok(ended.endedAt);
    assert.deepEqual(schedules.list(), []);
    assert.deepEqual(schedules.due(schedule.nextRunAt), []);
    assert.throws(() => schedules.pause(schedule.id, true), /ended/);
    assert.throws(() => schedules.ran(schedule.id, "job-2", new Date()), /ended/);
  } finally {
    done();
  }
});

test("the trigger refuses to delete a schedule", () => {
  const { store, schedules, done } = open();
  try {
    const schedule = schedules.add(input);
    assert.throws(
      () => store.db.prepare("DELETE FROM schedules WHERE id = ?").run(schedule.id),
      /schedules are never deleted: end them instead/,
    );
    assert.ok(schedules.get(schedule.id));
  } finally {
    done();
  }
});
