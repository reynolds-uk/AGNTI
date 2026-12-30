import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import {
  addSchedule,
  endSchedule,
  listSchedules,
  pauseSchedule,
} from "../src/http/schedule-routes.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-schedule-routes-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const schedules = new ScheduleStore(store.db, clock());
  return {
    schedules,
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const input = {
  title: "Research the garden room",
  lane: "research",
  ask: "Find the latest garden room research.",
  budgetPence: 500,
  rule: "every 2h",
};

test("listSchedules returns 200 with the schedules", () => {
  const { schedules, done } = open();
  try {
    const empty = listSchedules(schedules);
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body, { schedules: [] });

    const added = addSchedule(schedules, input);
    assert.equal(added.status, 201);
    const listed = listSchedules(schedules);
    assert.equal(listed.status, 200);
    const body = listed.body as { schedules: { id: number }[] };
    assert.equal(body.schedules.length, 1);
    assert.equal(body.schedules[0].id, (added.body as { schedule: { id: number } }).schedule.id);
  } finally {
    done();
  }
});

test("addSchedule returns 201 and saves the schedule", () => {
  const { schedules, done } = open();
  try {
    const result = addSchedule(schedules, { ...input, lane: "build", budgetPence: 0 });
    assert.equal(result.status, 201);
    const body = result.body as { schedule: Record<string, unknown> };
    assert.equal(body.schedule.title, input.title);
    assert.equal(body.schedule.lane, "build");
    assert.equal(body.schedule.ask, input.ask);
    assert.equal(body.schedule.budgetPence, 0);
    assert.equal(body.schedule.rule, input.rule);
    assert.ok(body.schedule.id);
    assert.equal(schedules.list().length, 1);
  } finally {
    done();
  }
});

test("addSchedule refuses a body that is not the expected shape", () => {
  const { schedules, done } = open();
  try {
    const badBodies: unknown[] = [
      null,
      "not an object",
      [],
      { ...input, extra: true },
      { ...input, title: 7 },
      { ...input, title: "" },
      { ...input, title: "two\nlines" },
      { ...input, lane: "other" },
      { ...input, ask: 7 },
      { ...input, ask: "" },
      { ...input, budgetPence: "500" },
      { ...input, budgetPence: 1.5 },
      { ...input, budgetPence: -1 },
      { ...input, rule: 7 },
      { title: input.title, lane: input.lane, ask: input.ask, budgetPence: input.budgetPence },
    ];
    for (const body of badBodies) {
      const result = addSchedule(schedules, body);
      assert.equal(result.status, 400);
      assert.equal(typeof (result.body as { error: unknown }).error, "string");
    }
    assert.deepEqual(schedules.list(), []);
  } finally {
    done();
  }
});

test("addSchedule refuses a bad rule with the store's message", () => {
  const { schedules, done } = open();
  try {
    const result = addSchedule(schedules, { ...input, rule: "whenever" });
    assert.equal(result.status, 400);
    const message = (result.body as { error: string }).error;
    assert.match(message, /Write a schedule as/);
    assert.deepEqual(schedules.list(), []);
  } finally {
    done();
  }
});

test("addSchedule refuses a 51st active schedule until one is ended", () => {
  const { schedules, done } = open();
  try {
    let firstId = 0;
    for (let i = 0; i < 50; i += 1) {
      const added = addSchedule(schedules, input);
      assert.equal(added.status, 201);
      if (i === 0) firstId = (added.body as { schedule: { id: number } }).schedule.id;
    }
    assert.equal(schedules.list().length, 50);

    const refused = addSchedule(schedules, input);
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body, {
      error: "You have 50 schedules. End one before adding another.",
    });
    assert.equal(schedules.list().length, 50);

    const ended = endSchedule(schedules, String(firstId));
    assert.equal(ended.status, 200);

    const addedAgain = addSchedule(schedules, input);
    assert.equal(addedAgain.status, 201);
    assert.equal(schedules.list().length, 50);
  } finally {
    done();
  }
});

test("pauseSchedule pauses and resumes a schedule", () => {
  const { schedules, done } = open();
  try {
    const added = addSchedule(schedules, input);
    const id = (added.body as { schedule: { id: number } }).schedule.id;

    const paused = pauseSchedule(schedules, String(id), { paused: true });
    assert.equal(paused.status, 200);
    assert.equal((paused.body as { schedule: { paused: boolean } }).schedule.paused, true);
    assert.equal(schedules.get(id)?.paused, true);

    const resumed = pauseSchedule(schedules, String(id), { paused: false });
    assert.equal(resumed.status, 200);
    assert.equal((resumed.body as { schedule: { paused: boolean } }).schedule.paused, false);
    assert.equal(schedules.get(id)?.paused, false);
  } finally {
    done();
  }
});

test("pauseSchedule refuses a body that is not exactly paused", () => {
  const { schedules, done } = open();
  try {
    const added = addSchedule(schedules, input);
    const id = (added.body as { schedule: { id: number } }).schedule.id;
    const badBodies: unknown[] = [
      null,
      "not an object",
      [],
      {},
      { paused: "yes" },
      { paused: 1 },
      { paused: true, extra: true },
    ];
    for (const body of badBodies) {
      const result = pauseSchedule(schedules, String(id), body);
      assert.equal(result.status, 400);
      assert.equal(typeof (result.body as { error: unknown }).error, "string");
    }
    assert.equal(schedules.get(id)?.paused, false);
  } finally {
    done();
  }
});

test("pauseSchedule returns 404 for an unknown, non-digit or ended schedule", () => {
  const { schedules, done } = open();
  try {
    const missing = pauseSchedule(schedules, "999", { paused: true });
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { error: "no such schedule" });

    const notDigits = pauseSchedule(schedules, "1a", { paused: true });
    assert.equal(notDigits.status, 404);
    assert.deepEqual(notDigits.body, { error: "no such schedule" });

    const added = addSchedule(schedules, input);
    const id = (added.body as { schedule: { id: number } }).schedule.id;
    const ended = endSchedule(schedules, String(id));
    assert.equal(ended.status, 200);

    const afterEnd = pauseSchedule(schedules, String(id), { paused: true });
    assert.equal(afterEnd.status, 404);
    assert.deepEqual(afterEnd.body, { error: "no such schedule" });
  } finally {
    done();
  }
});

test("endSchedule ends a schedule and returns 404 when there is none", () => {
  const { schedules, done } = open();
  try {
    const added = addSchedule(schedules, input);
    const id = (added.body as { schedule: { id: number } }).schedule.id;

    const ended = endSchedule(schedules, String(id));
    assert.equal(ended.status, 200);
    const body = ended.body as { schedule: { endedAt: string | null } };
    assert.ok(body.schedule.endedAt);
    assert.ok(schedules.get(id)?.endedAt);
    assert.deepEqual(schedules.list(), []);

    const again = endSchedule(schedules, String(id));
    assert.equal(again.status, 404);
    assert.deepEqual(again.body, { error: "no such schedule" });

    const missing = endSchedule(schedules, "999");
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { error: "no such schedule" });

    const notDigits = endSchedule(schedules, "abc");
    assert.equal(notDigits.status, 404);
    assert.deepEqual(notDigits.body, { error: "no such schedule" });
  } finally {
    done();
  }
});

test("a schedule that cannot be kept is refused in plain words, never the database's", () => {
  const store = new RecordStore({ path: ":memory:" });
  const s = new ScheduleStore(store.db);
  const ask = (more: Record<string, unknown>) => addSchedule(s, { title: "Weekly", lane: "research", ask: "What is new?", budgetPence: 0, rule: "every 2h", ...more });
  for (const more of [{ title: "\u0000" }, { ask: "\u0000" }]) {
    const r = ask(more);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /must be between 1 and/);
  }
  assert.equal((ask({ title: "Week\u0000ly" }).body as { schedule: { title: string } }).schedule.title, "Weekly");
  store.db.exec("CREATE TRIGGER no_room BEFORE INSERT ON schedules BEGIN SELECT RAISE(ABORT, 'no room'); END");
  assert.throws(() => ask({}), /no room/, "left to the server, which has the words for it");
  store.close();
});
