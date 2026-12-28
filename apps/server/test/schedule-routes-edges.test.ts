import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import type { Schedule } from "../src/jobs/schedules.ts";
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
  const dir = mkdtempSync(join(tmpdir(), "agnti-schedule-routes-edges-"));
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

function idOf(result: ReturnType<typeof addSchedule>): number {
  assert.equal(result.status, 201);
  return (result.body as { schedule: { id: number } }).schedule.id;
}

function sampleSchedule(): Schedule {
  return {
    id: 1,
    title: "Sample",
    lane: "research",
    ask: "Check the sample.",
    budgetPence: 0,
    rule: "every 2h",
    nextRunAt: "2026-12-16T11:00:00.000Z",
    lastJobId: null,
    paused: false,
    createdAt: "2026-12-16T09:00:00.000Z",
    endedAt: null,
  };
}

test("an empty list returns 200 with no schedules", () => {
  const { schedules, done } = open();
  try {
    assert.deepEqual(listSchedules(schedules), {
      status: 200,
      body: { schedules: [] },
    });
  } finally {
    done();
  }
});

test("empty input and every missing field are refused with 400 and nothing saved", () => {
  const { schedules, done } = open();
  try {
    const bodies: unknown[] = [
      undefined,
      null,
      {},
      [],
      "text",
      42,
      true,
    ];
    for (const field of ["title", "lane", "ask", "budgetPence", "rule"] as const) {
      const body: Record<string, unknown> = { ...input };
      delete body[field];
      bodies.push(body);
    }
    for (const body of bodies) {
      const result = addSchedule(schedules, body);
      assert.equal(result.status, 400);
      assert.equal(typeof (result.body as { error: unknown }).error, "string");
    }
    assert.deepEqual(listSchedules(schedules), { status: 200, body: { schedules: [] } });
  } finally {
    done();
  }
});

test("wrong types and wrong shapes for every field are refused", () => {
  const { schedules, done } = open();
  try {
    const cases: [string, unknown, RegExp][] = [
      ["title", 7, /title must be text/],
      ["title", null, /title must be text/],
      ["title", ["a"], /title must be text/],
      ["lane", "other", /lane must be research or build/],
      ["lane", "", /lane must be research or build/],
      ["lane", 7, /lane must be research or build/],
      ["ask", 7, /ask must be text/],
      ["ask", { text: "a" }, /ask must be text/],
      ["budgetPence", "500", /budget must be a whole number of pence/],
      ["budgetPence", 1.5, /budget must be a whole number of pence/],
      ["budgetPence", Number.NaN, /budget must be a whole number of pence/],
      ["budgetPence", Number.POSITIVE_INFINITY, /budget must be a whole number of pence/],
      ["budgetPence", -1, /budget must be between 0 and 5000 pence/],
      ["rule", 7, /rule must be text/],
      ["rule", null, /rule must be text/],
    ];
    for (const [field, value, pattern] of cases) {
      const body: Record<string, unknown> = { ...input };
      body[field] = value;
      const result = addSchedule(schedules, body);
      assert.equal(result.status, 400, `${field} wrong type`);
      assert.match((result.body as { error: string }).error, pattern);
    }
    assert.deepEqual(listSchedules(schedules), { status: 200, body: { schedules: [] } });
  } finally {
    done();
  }
});

test("a title of only spaces or a blank ask is refused and saved text is trimmed", () => {
  const { schedules, done } = open();
  try {
    for (const field of ["title", "ask"] as const) {
      for (const blank of ["", "   ", "\t", "\n", "\u00a0", " \t\u00a0 "]) {
        const result = addSchedule(schedules, { ...input, [field]: blank });
        assert.equal(result.status, 400);
        assert.equal(typeof (result.body as { error: unknown }).error, "string");
      }
    }
    const added = addSchedule(schedules, {
      ...input,
      title: "  Research the garden room\u00a0",
      ask: "\tFind the latest garden room research. \n",
    });
    assert.equal(added.status, 201);
    const schedule = (added.body as { schedule: Schedule }).schedule;
    assert.equal(schedule.title, "Research the garden room");
    assert.equal(schedule.ask, "Find the latest garden room research.");
  } finally {
    done();
  }
});

test("the largest allowed title, ask and budget are accepted and one past each is refused", () => {
  const { schedules, done } = open();
  try {
    const largest = addSchedule(schedules, {
      ...input,
      title: "t".repeat(120),
      ask: "a".repeat(4000),
      budgetPence: 5000,
    });
    assert.equal(largest.status, 201);
    const saved = (largest.body as { schedule: Schedule }).schedule;
    assert.equal(saved.title.length, 120);
    assert.equal(saved.ask.length, 4000);
    assert.equal(saved.budgetPence, 5000);

    const tooLongTitle = addSchedule(schedules, { ...input, title: "t".repeat(121) });
    assert.deepEqual(tooLongTitle, {
      status: 400,
      body: { error: "title must be between 1 and 120 characters" },
    });
    const tooLongAsk = addSchedule(schedules, { ...input, ask: "a".repeat(4001) });
    assert.deepEqual(tooLongAsk, {
      status: 400,
      body: { error: "ask must be between 1 and 4000 characters" },
    });
    const tooMuchBudget = addSchedule(schedules, { ...input, budgetPence: 5001 });
    assert.deepEqual(tooMuchBudget, {
      status: 400,
      body: { error: "budget must be between 0 and 5000 pence" },
    });
    assert.equal(listSchedules(schedules).body && (listSchedules(schedules).body as { schedules: unknown[] }).schedules.length, 1);
  } finally {
    done();
  }
});

// Fault: schedule titles and asks counted UTF-16 units, so a 120-character emoji title was refused even though the record allows 120 characters.
test("titles and asks count 120 and 4000 whole characters even with emoji", () => {
  const { schedules, done } = open();
  try {
    const allowed = addSchedule(schedules, {
      ...input,
      title: "😀".repeat(120),
      ask: "🎉".repeat(4000),
    });
    assert.equal(allowed.status, 201);
    const saved = (allowed.body as { schedule: Schedule }).schedule;
    assert.equal(saved.title, "😀".repeat(120));
    assert.equal(saved.ask, "🎉".repeat(4000));

    assert.deepEqual(addSchedule(schedules, { ...input, title: "😀".repeat(121) }), {
      status: 400,
      body: { error: "title must be between 1 and 120 characters" },
    });
    assert.deepEqual(addSchedule(schedules, { ...input, ask: "🎉".repeat(4001) }), {
      status: 400,
      body: { error: "ask must be between 1 and 4000 characters" },
    });
  } finally {
    done();
  }
});

test("a budget over the monthly ceiling is refused with the plain reason", () => {
  const { schedules, done } = open();
  try {
    const refused = addSchedule(schedules, { ...input, budgetPence: 5001 });
    assert.deepEqual(refused, {
      status: 400,
      body: { error: "budget must be between 0 and 5000 pence" },
    });
    const atCeiling = addSchedule(schedules, { ...input, budgetPence: 5000 });
    assert.equal(atCeiling.status, 201);
    assert.equal((atCeiling.body as { schedule: Schedule }).schedule.budgetPence, 5000);
    assert.equal(listSchedules(schedules).body && (listSchedules(schedules).body as { schedules: unknown[] }).schedules.length, 1);
  } finally {
    done();
  }
});

test("rules with an hour of 24, a negative or fractional hour, or no days chosen are refused plainly", () => {
  const { schedules, done } = open();
  try {
    const rules = [
      "daily 24:00",
      "daily -1:00",
      "daily 25:00",
      "daily 06:60",
      "weekdays 12:60",
      "every 0h",
      "every 25h",
      "every 7.5h",
      "weekdays",
      "daily",
      "every",
      "",
      "2020-01-01 daily 06:30",
    ];
    for (const rule of rules) {
      const result = addSchedule(schedules, { ...input, rule });
      assert.equal(result.status, 400, rule);
      assert.match((result.body as { error: string }).error, /Write a schedule as/);
    }
    for (const rule of ["daily 00:00", "weekdays 23:59", "every 1h", "every 24h"]) {
      assert.equal(addSchedule(schedules, { ...input, rule }).status, 201, rule);
    }
    assert.equal((listSchedules(schedules).body as { schedules: unknown[] }).schedules.length, 4);
  } finally {
    done();
  }
});

// Fault: a valid rule with surrounding spaces over 40 characters reached the database and surfaced a raw CHECK constraint error.
test("a rule with surrounding spaces is trimmed before saving and still accepted within 40 characters", () => {
  const { schedules, done } = open();
  try {
    const padded = addSchedule(schedules, {
      ...input,
      rule: " ".repeat(35) + "  every 2h  ",
    });
    assert.equal(padded.status, 201);
    assert.equal((padded.body as { schedule: Schedule }).schedule.rule, "every 2h");

    const tooLong = addSchedule(schedules, { ...input, rule: "daily 06:30" + " ".repeat(30) });
    assert.equal(tooLong.status, 201);
    assert.equal((tooLong.body as { schedule: Schedule }).schedule.rule, "daily 06:30");
  } finally {
    done();
  }
});

test("quotes, emoji and non-English letters in a schedule are kept exactly", () => {
  const { schedules, done } = open();
  try {
    const title = 'Zoë\'s "garden" 🎉 日本語';
    const ask = 'Check café "quotes", Привет and 東京 🚀';
    const added = addSchedule(schedules, { ...input, title, ask });
    assert.equal(added.status, 201);
    const schedule = (added.body as { schedule: Schedule }).schedule;
    assert.equal(schedule.title, title);
    assert.equal(schedule.ask, ask);
    const listed = (listSchedules(schedules).body as { schedules: Schedule[] }).schedules;
    assert.equal(listed.length, 1);
    assert.equal(listed[0].title, title);
    assert.equal(listed[0].ask, ask);
  } finally {
    done();
  }
});

test("names such as toString and __proto__ used as keys are refused as unexpected fields", () => {
  const { schedules, done } = open();
  try {
    for (const key of ["toString", "__proto__", "constructor", "hasOwnProperty"]) {
      const body = JSON.parse(
        `{"title":"Title","lane":"research","ask":"Ask","budgetPence":0,"rule":"every 2h",${JSON.stringify(key)}:true}`,
      ) as unknown;
      assert.deepEqual(addSchedule(schedules, body), {
        status: 400,
        body: { error: `unexpected field: ${key}` },
      });
    }
    const added = addSchedule(schedules, { ...input, title: "__proto__", ask: "toString" });
    assert.equal(added.status, 201);
    assert.equal((added.body as { schedule: Schedule }).schedule.title, "__proto__");
    assert.equal((added.body as { schedule: Schedule }).schedule.ask, "toString");
  } finally {
    done();
  }
});

test("unexpected fields such as startAt or days are refused and nothing is saved", () => {
  const { schedules, done } = open();
  try {
    for (const extra of ["startAt", "days", "extra", ""]) {
      const body = { ...input, [extra]: extra === "days" ? [] : "x" };
      const result = addSchedule(schedules, body);
      assert.deepEqual(result, {
        status: 400,
        body: { error: `unexpected field: ${extra}` },
      });
    }
    assert.deepEqual(listSchedules(schedules), { status: 200, body: { schedules: [] } });
  } finally {
    done();
  }
});

test("fields inherited from a prototype are not read as the request", () => {
  const { schedules, done } = open();
  try {
    const inherited = Object.create(input) as unknown;
    assert.equal(addSchedule(schedules, inherited).status, 400);
    const added = addSchedule(schedules, input);
    const id = idOf(added);
    const inheritedPause = Object.create({ paused: true }) as unknown;
    assert.equal(pauseSchedule(schedules, String(id), inheritedPause).status, 400);
    assert.equal(schedules.get(id)?.paused, false);
  } finally {
    done();
  }
});

// Fault: null, throwing getters and revoked proxies threw out of the schedule handlers instead of giving a plain 400.
test("bodies with throwing getters or revoked proxies are answered with a plain 400", () => {
  const { schedules, done } = open();
  try {
    const hostileKeys = new Proxy({}, {
      ownKeys() {
        throw new Error("hostile keys");
      },
    });
    assert.deepEqual(addSchedule(schedules, hostileKeys), {
      status: 400,
      body: { error: "the request must be an object" },
    });

    const throwingGetter = {
      ...input,
      get title(): string {
        throw new Error("hostile title");
      },
    };
    const getterResult = addSchedule(schedules, throwingGetter);
    assert.equal(getterResult.status, 400);
    assert.equal(typeof (getterResult.body as { error: unknown }).error, "string");

    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    assert.equal(addSchedule(schedules, revoked.proxy).status, 400);
    assert.equal(pauseSchedule(schedules, "1", revoked.proxy).status, 400);
  } finally {
    done();
  }
});

test("repeated calls give the same answer", () => {
  const { schedules, done } = open();
  try {
    const bad = { ...input, rule: "whenever" };
    const firstError = addSchedule(schedules, bad);
    const secondError = addSchedule(schedules, bad);
    assert.deepEqual(secondError, firstError);
    assert.equal(firstError.status, 400);

    const added = addSchedule(schedules, input);
    const id = idOf(added);
    assert.deepEqual(listSchedules(schedules), listSchedules(schedules));

    const paused = pauseSchedule(schedules, String(id), { paused: true });
    assert.deepEqual(pauseSchedule(schedules, String(id), { paused: true }), paused);

    assert.equal(endSchedule(schedules, String(id)).status, 200);
    assert.deepEqual(listSchedules(schedules), listSchedules(schedules));
    assert.deepEqual(
      endSchedule(schedules, String(id)),
      endSchedule(schedules, String(id)),
    );
  } finally {
    done();
  }
});

test("pauseSchedule refuses bodies that are not exactly one boolean paused field", () => {
  const { schedules, done } = open();
  try {
    const id = idOf(addSchedule(schedules, input));
    const badBodies: unknown[] = [
      undefined,
      null,
      "text",
      42,
      true,
      [],
      {},
      { paused: "yes" },
      { paused: 1 },
      { paused: null },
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

test("changing a schedule that has ended gets 404, and ending one twice gets 404", () => {
  const { schedules, done } = open();
  try {
    const id = idOf(addSchedule(schedules, input));
    const ended = endSchedule(schedules, String(id));
    assert.equal(ended.status, 200);
    assert.ok((ended.body as { schedule: Schedule }).schedule.endedAt);

    assert.deepEqual(pauseSchedule(schedules, String(id), { paused: true }), {
      status: 404,
      body: { error: "no such schedule" },
    });
    assert.deepEqual(pauseSchedule(schedules, String(id), { paused: false }), {
      status: 404,
      body: { error: "no such schedule" },
    });
    assert.deepEqual(endSchedule(schedules, String(id)), {
      status: 404,
      body: { error: "no such schedule" },
    });
    assert.equal(schedules.get(id)?.paused, false);
    assert.ok(schedules.get(id)?.endedAt);

    const listed = (listSchedules(schedules).body as { schedules: Schedule[] }).schedules;
    assert.equal(listed.length, 1);
    assert.ok(listed[0].endedAt);
  } finally {
    done();
  }
});

test("pause and end refuse an id that does not exist or is not a canonical number", () => {
  const { schedules, done } = open();
  try {
    idOf(addSchedule(schedules, input));
    const ids = [
      "999",
      "0",
      "01",
      "1a",
      "-1",
      "+1",
      " 1",
      "1 ",
      "1.0",
      "1e2",
      "",
      "9".repeat(400),
      "18446744073709551616",
    ];
    for (const id of ids) {
      assert.deepEqual(pauseSchedule(schedules, id, { paused: true }), {
        status: 404,
        body: { error: "no such schedule" },
      });
      assert.deepEqual(endSchedule(schedules, id), {
        status: 404,
        body: { error: "no such schedule" },
      });
    }
    assert.equal(schedules.get(1)?.paused, false);
    assert.equal(schedules.get(1)?.endedAt, null);
  } finally {
    done();
  }
});

// Fault: an invalid rule was answered with 409 at the 50-schedule cap instead of the validation error the docs promise for an invalid request.
test("an invalid rule is refused with 400 even when 50 active schedules already exist", () => {
  const { schedules, done } = open();
  try {
    for (let i = 0; i < 50; i += 1) {
      assert.equal(addSchedule(schedules, { ...input, title: `Schedule ${i}` }).status, 201);
    }
    const invalid = addSchedule(schedules, { ...input, rule: "whenever" });
    assert.equal(invalid.status, 400);
    assert.match((invalid.body as { error: string }).error, /Write a schedule as/);
    const refused = addSchedule(schedules, input);
    assert.deepEqual(refused, {
      status: 409,
      body: { error: "You have 50 schedules. End one before adding another." },
    });
    assert.equal((listSchedules(schedules).body as { schedules: unknown[] }).schedules.length, 50);
  } finally {
    done();
  }
});

test("two hundred schedules are listed and ended ones stay apart from the fifty active", () => {
  const { schedules, done } = open();
  try {
    for (let batch = 0; batch < 4; batch += 1) {
      const ids: number[] = [];
      for (let i = 0; i < 50; i += 1) {
        ids.push(
          idOf(
            addSchedule(schedules, {
              ...input,
              title: `Schedule ${batch * 50 + i}`,
              rule: "every 1h",
            }),
          ),
        );
      }
      if (batch < 3) {
        for (const id of ids) assert.equal(endSchedule(schedules, String(id)).status, 200);
      }
    }

    const listed = (listSchedules(schedules).body as { schedules: Schedule[] }).schedules;
    assert.equal(listed.length, 200);
    assert.equal(listed.filter((schedule) => schedule.endedAt === null).length, 50);
    assert.equal(listed.filter((schedule) => schedule.endedAt !== null).length, 150);
    assert.equal(new Set(listed.map((schedule) => schedule.id)).size, 200);
    assert.deepEqual(listSchedules(schedules), listSchedules(schedules));

    const refused = addSchedule(schedules, input);
    assert.equal(refused.status, 409);
    assert.equal((listSchedules(schedules).body as { schedules: Schedule[] }).schedules.length, 200);
  } finally {
    done();
  }
});

test("a store failure is answered with a plain error instead of throwing", () => {
  const fake = (overrides: Record<string, unknown>) =>
    overrides as unknown as ScheduleStore;

  assert.deepEqual(
    listSchedules(fake({
      list() {
        throw new Error("closed record");
      },
    })),
    { status: 500, body: { error: "the schedules cannot be read" } },
  );

  assert.deepEqual(
    addSchedule(fake({
      list() {
        throw new Error("closed record");
      },
    }), input),
    { status: 500, body: { error: "the schedules cannot be read" } },
  );

  assert.deepEqual(
    addSchedule(fake({
      list: () => [],
      add() {
        throw new Error("store refused");
      },
    }), input),
    { status: 400, body: { error: "store refused" } },
  );

  const hostileThrow = {
    toString() {
      throw new Error("hostile error value");
    },
  };
  assert.deepEqual(
    addSchedule(fake({
      list: () => [],
      add() {
        throw hostileThrow;
      },
    }), input),
    { status: 400, body: { error: "the schedule could not be saved" } },
  );

  const active = sampleSchedule();
  assert.deepEqual(
    pauseSchedule(fake({
      get: () => active,
      pause() {
        throw new Error("pause failed");
      },
    }), "1", { paused: true }),
    { status: 404, body: { error: "no such schedule" } },
  );
  assert.deepEqual(
    endSchedule(fake({
      get: () => active,
      end() {
        throw new Error("end failed");
      },
    }), "1"),
    { status: 404, body: { error: "no such schedule" } },
  );
  assert.deepEqual(
    endSchedule(fake({
      get() {
        throw new Error("read failed");
      },
    }), "1"),
    { status: 404, body: { error: "no such schedule" } },
  );
});

test("a signed-out caller gets 401 from every schedule route", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-schedule-routes-signed-out-"));
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const headers = { "Content-Type": "application/json", "X-AGNTI": "1" };
    const routes: { method: string; path: string; body?: object }[] = [
      { method: "GET", path: "/api/schedules" },
      { method: "POST", path: "/api/schedules", body: input },
      { method: "POST", path: "/api/schedules/1/pause", body: { paused: true } },
      { method: "POST", path: "/api/schedules/1/end", body: {} },
    ];
    for (const route of routes) {
      const response = await fetch(`${server.url}${route.path}`, {
        method: route.method,
        headers,
        body: route.body ? JSON.stringify(route.body) : undefined,
      });
      assert.equal(response.status, 401, `${route.method} ${route.path}`);
      assert.deepEqual(await response.json(), { error: "sign in first" });
    }
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
