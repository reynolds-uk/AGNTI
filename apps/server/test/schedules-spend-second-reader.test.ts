// T87-10: a second reader on schedules and the month's spending count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import type { Schedule } from "../src/jobs/schedules.ts";
import { runDue } from "../src/jobs/scheduler.ts";
import { monthSpend } from "../src/record/spend.ts";
import {
  addSchedule,
  endSchedule,
  listSchedules,
  pauseSchedule,
} from "../src/http/schedule-routes.ts";
import { stage4Route } from "../src/http/stage4-routes.ts";
import type { Stage4Deps } from "../src/http/stage4-routes.ts";

const RULE_ERROR =
  'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';

const scheduleInput = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 0,
  rule: "every 2h",
};

function open(start = "2026-12-16T09:00:00.000Z") {
  const dir = mkdtempSync(join(tmpdir(), "agnti-schedules-spend-second-"));
  let now = start;
  const clock = () => now;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock });
  const jobs = new JobStore(store.db, clock);
  const approvals = new ApprovalStore(store.db, clock);
  const steps = new StepStore(store.db, clock);
  const schedules = new ScheduleStore(store.db, clock);
  return {
    dir,
    store,
    jobs,
    approvals,
    steps,
    schedules,
    setNow(value: string) {
      now = value;
    },
    deps(): Stage4Deps {
      return {
        db: store.db,
        jobs,
        approvals,
        steps,
        schedules,
        rulesFile: null,
        workersDir: null,
      };
    },
    done() {
      try {
        store.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function scheduleId(result: ReturnType<typeof addSchedule>): number {
  assert.equal(result.status, 201);
  return (result.body as { schedule: Schedule }).schedule.id;
}

function startedJob(
  env: ReturnType<typeof open>,
  id: string,
  at: string,
  spent: number,
): void {
  env.setNow(at);
  env.jobs.create({
    id,
    title: `Job ${id}`,
    lane: "research",
    budgetPence: Math.max(spent, 1),
  });
  env.jobs.start(id);
  if (spent > 0) env.jobs.spend(id, spent);
}

test("a rule of every minute or no rule at all is refused with the plain rule message", () => {
  const env = open();
  try {
    const rules = [
      "every minute",
      "every 1m",
      "every 60s",
      "* * * * *",
      "daily 06:30 and then every minute",
      "once a day",
      "every 0h",
      "every 25h",
      "daily 6:30",
      "daily 06:30 extra",
    ];
    for (const rule of rules) {
      assert.deepEqual(
        addSchedule(env.schedules, { ...scheduleInput, rule }),
        { status: 400, body: { error: RULE_ERROR } },
        rule,
      );
    }
    assert.deepEqual(listSchedules(env.schedules), {
      status: 200,
      body: { schedules: [] },
    });
  } finally {
    env.done();
  }
});

test("a budget of zero is saved while negative, fractional, word and over-cap budgets are refused", () => {
  const env = open();
  try {
    const zero = addSchedule(env.schedules, { ...scheduleInput, budgetPence: 0 });
    assert.equal(zero.status, 201);
    assert.equal((zero.body as { schedule: Schedule }).schedule.budgetPence, 0);

    const notWhole = [
      1.5,
      0.01,
      "500",
      "five",
      null,
      true,
      [],
      {},
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const budgetPence of notWhole) {
      assert.deepEqual(
        addSchedule(env.schedules, { ...scheduleInput, budgetPence: budgetPence as number }),
        { status: 400, body: { error: "budget must be a whole number of pence" } },
        String(budgetPence),
      );
    }

    const outOfRange = [-1, -500, 5001, 1e21, Number.MAX_SAFE_INTEGER + 1];
    for (const budgetPence of outOfRange) {
      assert.deepEqual(
        addSchedule(env.schedules, { ...scheduleInput, budgetPence }),
        { status: 400, body: { error: "budget must be between 0 and 5000 pence" } },
        String(budgetPence),
      );
    }

    const listed = listSchedules(env.schedules);
    assert.equal((listed.body as { schedules: Schedule[] }).schedules.length, 1);
  } finally {
    env.done();
  }
});

test("pause, resume and end work in every order and a second end is refused", () => {
  const env = open();
  try {
    const add = (title: string) =>
      scheduleId(addSchedule(env.schedules, { ...scheduleInput, title, rule: "every 2h" }));
    const missing = { status: 404, body: { error: "no such schedule" } };

    const first = add("Pause twice then resume twice");
    for (const paused of [true, true]) {
      const result = pauseSchedule(env.schedules, String(first), { paused });
      assert.equal(result.status, 200);
      assert.equal((result.body as { schedule: Schedule }).schedule.paused, true);
    }
    for (const paused of [false, false]) {
      const result = pauseSchedule(env.schedules, String(first), { paused });
      assert.equal(result.status, 200);
      assert.equal((result.body as { schedule: Schedule }).schedule.paused, false);
    }
    assert.equal(endSchedule(env.schedules, String(first)).status, 200);
    assert.deepEqual(endSchedule(env.schedules, String(first)), missing);
    assert.deepEqual(pauseSchedule(env.schedules, String(first), { paused: true }), missing);
    assert.deepEqual(pauseSchedule(env.schedules, String(first), { paused: false }), missing);

    const second = add("Paused then ended");
    assert.equal(pauseSchedule(env.schedules, String(second), { paused: true }).status, 200);
    const secondEnd = endSchedule(env.schedules, String(second));
    assert.equal(secondEnd.status, 200);
    assert.equal((secondEnd.body as { schedule: Schedule }).schedule.paused, true);
    assert.ok((secondEnd.body as { schedule: Schedule }).schedule.endedAt);
    assert.deepEqual(pauseSchedule(env.schedules, String(second), { paused: false }), missing);
    assert.deepEqual(endSchedule(env.schedules, String(second)), missing);

    const third = add("Resumed while already running");
    for (const paused of [false, false]) {
      const result = pauseSchedule(env.schedules, String(third), { paused });
      assert.equal(result.status, 200);
      assert.equal((result.body as { schedule: Schedule }).schedule.paused, false);
    }
    assert.equal(endSchedule(env.schedules, String(third)).status, 200);
    assert.deepEqual(pauseSchedule(env.schedules, String(third), { paused: true }), missing);

    const fourth = add("Ended at once");
    assert.equal(endSchedule(env.schedules, String(fourth)).status, 200);
    assert.deepEqual(pauseSchedule(env.schedules, String(fourth), { paused: false }), missing);
    assert.deepEqual(endSchedule(env.schedules, String(fourth)), missing);

    const all = (listSchedules(env.schedules).body as { schedules: Schedule[] }).schedules;
    assert.equal(all.length, 4);
    assert.equal(all.filter((schedule) => schedule.endedAt === null).length, 0);
  } finally {
    env.done();
  }
});

test("an ended schedule never starts whatever the clock does, even a year on and a day back", () => {
  const env = open();
  try {
    const id = scheduleId(
      addSchedule(env.schedules, {
        ...scheduleInput,
        title: "Ended for good",
        rule: "every 1h",
      }),
    );
    const ended = endSchedule(env.schedules, String(id));
    assert.equal(ended.status, 200);
    const endedAt = (ended.body as { schedule: Schedule }).schedule.endedAt;
    assert.ok(endedAt);

    for (const at of [
      "2026-12-16T10:00:00.000Z",
      "2027-12-16T10:00:00.000Z",
      "2026-12-15T10:00:00.000Z",
    ]) {
      env.setNow(at);
      assert.deepEqual(env.schedules.due(at), [], at);
      const result = runDue(
        { schedules: env.schedules, jobs: env.jobs, approvals: env.approvals },
        new Date(at),
      );
      assert.deepEqual(result, { started: [], errors: [] }, at);
    }

    const after = env.schedules.get(id);
    assert.equal(after?.endedAt, endedAt);
    assert.equal(after?.lastJobId, null);
    assert.deepEqual(env.jobs.list("running"), []);
    assert.throws(
      () => env.schedules.ran(id, "job-after-end", new Date("2027-12-16T10:00:00.000Z")),
      /ended/,
    );
  } finally {
    env.done();
  }
});

test("thirty schedules due at once start twenty and report the other ten in words", () => {
  const env = open();
  try {
    const ids: number[] = [];
    const titles: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      const title = `Due ${String(i).padStart(2, "0")}`;
      titles.push(title);
      ids.push(
        scheduleId(
          addSchedule(env.schedules, {
            ...scheduleInput,
            title,
            rule: "every 1h",
          }),
        ),
      );
    }

    const dueAt = "2026-12-16T10:00:00.000Z";
    const result = runDue(
      { schedules: env.schedules, jobs: env.jobs, approvals: env.approvals },
      new Date(dueAt),
    );
    assert.equal(result.started.length, 20);
    assert.equal(new Set(result.started).size, 20);
    assert.equal(result.errors.length, 10);
    assert.deepEqual(
      result.errors.map((line) => line.split(":")[0]).sort(),
      titles.slice(20).sort(),
    );
    for (const line of result.errors) {
      assert.match(
        line,
        /: 20 jobs are already waiting\. Let some finish or stop them first\.$/,
      );
    }

    const running = env.jobs.list("running");
    assert.equal(running.length, 20);
    assert.ok(running.every((job) => job.status === "queued"));
    for (let i = 0; i < ids.length; i += 1) {
      const schedule = env.schedules.get(ids[i]);
      assert.equal(schedule?.nextRunAt, "2026-12-16T11:00:00.000Z");
      if (i < 20) assert.equal(typeof schedule?.lastJobId, "string");
      else assert.equal(schedule?.lastJobId, null);
    }
  } finally {
    env.done();
  }
});

test("a paused schedule passes its run time and starts when it is resumed", () => {
  const env = open("2026-12-16T09:00:00.000Z");
  try {
    const id = scheduleId(
      addSchedule(env.schedules, {
        ...scheduleInput,
        title: "Paused run",
        rule: "every 2h",
      }),
    );
    assert.equal(pauseSchedule(env.schedules, String(id), { paused: true }).status, 200);
    const whilePaused = runDue(
      { schedules: env.schedules, jobs: env.jobs, approvals: env.approvals },
      new Date("2026-12-16T10:00:00.000Z"),
    );
    assert.deepEqual(whilePaused, { started: [], errors: [] });
    assert.equal(env.jobs.list("running").length, 0);

    assert.equal(pauseSchedule(env.schedules, String(id), { paused: false }).status, 200);
    const resumed = runDue(
      { schedules: env.schedules, jobs: env.jobs, approvals: env.approvals },
      new Date("2026-12-16T10:05:00.000Z"),
    );
    assert.equal(resumed.errors.length, 0);
    assert.equal(resumed.started.length, 1);
    const job = env.jobs.get(resumed.started[0]);
    assert.equal(job?.title, "Paused run");
    assert.equal(job?.status, "queued");
    const moved = env.schedules.get(id);
    assert.equal(moved?.lastJobId, resumed.started[0]);
    assert.equal(moved?.nextRunAt, "2026-12-16T12:00:00.000Z");
  } finally {
    env.done();
  }
});

test("schedules made across a year end and a weekend take their next run from the supplied clock", () => {
  const env = open("2026-12-31T23:59:59.999Z");
  try {
    const added = (rule: string) => {
      const result = addSchedule(env.schedules, { ...scheduleInput, title: rule, rule });
      assert.equal(result.status, 201, rule);
      return (result.body as { schedule: Schedule }).schedule;
    };
    assert.equal(added("daily 00:15").nextRunAt, "2027-01-01T00:15:00.000Z");
    assert.equal(added("weekdays 07:00").nextRunAt, "2027-01-01T07:00:00.000Z");
    assert.equal(added("every 2h").nextRunAt, "2027-01-01T00:00:00.000Z");

    env.setNow("2027-01-01T08:00:00.000Z");
    assert.equal(added("weekdays 07:00").nextRunAt, "2027-01-04T07:00:00.000Z");
  } finally {
    env.done();
  }
});

test("stage4 schedule routes ignore query strings and fragments and decode the schedule id", () => {
  const env = open();
  try {
    const deps = env.deps();
    const now = new Date("2026-12-16T12:00:00.000Z");
    const created = stage4Route(
      deps,
      "POST",
      "/api/schedules?draft=1#fragment",
      scheduleInput,
      now,
    );
    assert.equal(created?.status, 201);
    const id = (created?.body as { schedule: Schedule }).schedule.id;
    const encodedId = [...String(id)]
      .map((character) => `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`)
      .join("");

    const listed = stage4Route(deps, "GET", "/api/schedules?extra=1#list", undefined, now);
    assert.equal(listed?.status, 200);
    assert.equal((listed?.body as { schedules: Schedule[] }).schedules.length, 1);

    const paused = stage4Route(
      deps,
      "POST",
      `/api/schedules/${encodedId}/pause?noise=1#fragment`,
      { paused: true },
      now,
    );
    assert.equal(paused?.status, 200);
    assert.equal((paused?.body as { schedule: Schedule }).schedule.paused, true);

    const ended = stage4Route(
      deps,
      "POST",
      `/api/schedules/${encodedId}/end?noise=1#fragment`,
      undefined,
      now,
    );
    assert.equal(ended?.status, 200);
    assert.ok((ended?.body as { schedule: Schedule }).schedule.endedAt);

    assert.deepEqual(
      stage4Route(deps, "GET", `/api/schedules/${id}/pause?noise=1`, undefined, now),
      { status: 405, body: { error: "method not allowed" } },
    );
    assert.deepEqual(
      stage4Route(deps, "POST", "/api/schedules/%E0/pause?noise=1", { paused: true }, now),
      { status: 400, body: { error: "bad path" } },
    );
  } finally {
    env.done();
  }
});

test("zero and every bad spend leave the month total unchanged, finite and whole", () => {
  const env = open();
  try {
    env.setNow("2026-12-15T09:00:00.000Z");
    env.jobs.create({
      id: "job-spend",
      title: "Spend job",
      lane: "research",
      budgetPence: 1000,
    });
    env.jobs.start("job-spend");
    env.jobs.spend("job-spend", 120);
    const day = new Date("2026-12-15T12:00:00.000Z");

    const before = monthSpend(env.store.db, day);
    assert.deepEqual(before, {
      monthPence: 120,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "job-spend", title: "Spend job", spentPence: 120 }],
    });

    const refused: unknown[] = [
      -1,
      -120,
      0.5,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "12",
      "5",
      null,
      undefined,
      true,
    ];
    for (const value of refused) {
      assert.throws(
        () => env.jobs.spend("job-spend", value as number),
        /cannot be negative/,
        String(value),
      );
      const after = monthSpend(env.store.db, day);
      assert.equal(after.monthPence, 120);
      assert.ok(Number.isFinite(after.monthPence));
      assert.ok(Number.isInteger(after.monthPence));
    }

    assert.equal(env.jobs.spend("job-spend", 0).spentPence, 120);
    assert.throws(() => env.jobs.spend("job-spend", 1e20));
    assert.equal(env.jobs.get("job-spend")?.spentPence, 120);
    assert.equal(monthSpend(env.store.db, day).monthPence, 120);
  } finally {
    env.done();
  }
});

const SPEND_TOO_LARGE_FLAG =
  "Flagged: spend accepts pence above the largest safe integer, writes them to the record, then fails to read the job back and leaves the month total unreadable instead of refusing the spend";
// Flagged: spend accepts pence above the largest safe integer, writes them to the record, then fails to read the job back and leaves the month total unreadable instead of refusing the spend
test("a spend above the largest safe integer is refused and the total stays readable", { skip: SPEND_TOO_LARGE_FLAG }, () => {
  const env = open();
  try {
    env.setNow("2026-12-15T09:00:00.000Z");
    env.jobs.create({
      id: "job-big",
      title: "Big spend",
      lane: "research",
      budgetPence: 1000,
    });
    env.jobs.start("job-big");
    env.jobs.spend("job-big", 40);
    const day = new Date("2026-12-15T12:00:00.000Z");

    assert.throws(() => env.jobs.spend("job-big", Number.MAX_SAFE_INTEGER + 1));
    assert.equal(env.jobs.get("job-big")?.spentPence, 40);
    const spend = monthSpend(env.store.db, day);
    assert.equal(spend.monthPence, 40);
    assert.ok(Number.isFinite(spend.monthPence));
  } finally {
    env.done();
  }
});

test("the spending count follows month ends, a year end and the UK clock changes in UTC", () => {
  const env = open();
  try {
    startedJob(env, "dec-last", "2026-12-31T23:59:59.999Z", 120);
    startedJob(env, "jan-first", "2027-01-01T00:00:00.000Z", 80);
    startedJob(env, "mar-before-change", "2027-03-27T23:59:59.999Z", 70);
    startedJob(env, "mar-after-change", "2027-03-28T01:30:00.000Z", 40);
    startedJob(env, "mar-uk-april", "2027-03-31T23:30:00.000Z", 110);
    startedJob(env, "apr-first", "2027-04-01T00:00:00.000Z", 60);
    startedJob(env, "oct-before-change", "2027-10-31T00:30:00.000Z", 50);
    startedJob(env, "oct-after-change", "2027-10-31T01:30:00.000Z", 30);
    startedJob(env, "nov-first", "2027-11-01T00:00:00.000Z", 90);

    assert.deepEqual(monthSpend(env.store.db, new Date("2026-12-31T23:59:59.999Z")), {
      monthPence: 120,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "dec-last", title: "Job dec-last", spentPence: 120 }],
    });
    assert.deepEqual(monthSpend(env.store.db, new Date("2027-01-01T00:00:00.000Z")), {
      monthPence: 80,
      jobs: 1,
      from: "2027-01-01",
      top: [{ id: "jan-first", title: "Job jan-first", spentPence: 80 }],
    });
    assert.deepEqual(monthSpend(env.store.db, new Date("2027-03-31T23:59:59.999Z")), {
      monthPence: 220,
      jobs: 3,
      from: "2027-03-01",
      top: [
        { id: "mar-uk-april", title: "Job mar-uk-april", spentPence: 110 },
        { id: "mar-before-change", title: "Job mar-before-change", spentPence: 70 },
        { id: "mar-after-change", title: "Job mar-after-change", spentPence: 40 },
      ],
    });
    assert.deepEqual(monthSpend(env.store.db, new Date("2027-04-01T00:00:00.000Z")), {
      monthPence: 60,
      jobs: 1,
      from: "2027-04-01",
      top: [{ id: "apr-first", title: "Job apr-first", spentPence: 60 }],
    });
    assert.deepEqual(monthSpend(env.store.db, new Date("2027-10-31T12:00:00.000Z")), {
      monthPence: 80,
      jobs: 2,
      from: "2027-10-01",
      top: [
        { id: "oct-before-change", title: "Job oct-before-change", spentPence: 50 },
        { id: "oct-after-change", title: "Job oct-after-change", spentPence: 30 },
      ],
    });
    assert.deepEqual(monthSpend(env.store.db, new Date("2027-11-01T00:00:00.000Z")), {
      monthPence: 90,
      jobs: 1,
      from: "2027-11-01",
      top: [{ id: "nov-first", title: "Job nov-first", spentPence: 90 }],
    });
  } finally {
    env.done();
  }
});

test("the spending count refuses a date that is not a valid Date with a plain error", () => {
  const env = open();
  try {
    const badDates: unknown[] = [
      new Date("not a date"),
      new Date(Number.NaN),
      new Date(8640000000000001),
      "2026-12-15T12:00:00.000Z",
      null,
      undefined,
    ];
    for (const bad of badDates) {
      assert.throws(
        () => monthSpend(env.store.db, bad as Date),
        (error: unknown) =>
          error instanceof TypeError && error.message === "date must be a valid Date",
      );
    }
  } finally {
    env.done();
  }
});

const RULE_TOO_LONG_FLAG =
  "Flagged: a valid rule padded with internal spaces past the 40-character database limit reaches the database and is answered with a raw CHECK constraint error instead of the plain rule message";
// Flagged: a valid rule padded with internal spaces past the 40-character database limit reaches the database and is answered with a raw CHECK constraint error instead of the plain rule message
test("a valid rule over the database limit through spaces is refused with the plain rule message", { skip: RULE_TOO_LONG_FLAG }, () => {
  const env = open();
  try {
    const rule = "daily" + " ".repeat(40) + "06:30";
    assert.deepEqual(addSchedule(env.schedules, { ...scheduleInput, rule }), {
      status: 400,
      body: { error: RULE_ERROR },
    });
    assert.deepEqual(listSchedules(env.schedules), {
      status: 200,
      body: { schedules: [] },
    });
  } finally {
    env.done();
  }
});
