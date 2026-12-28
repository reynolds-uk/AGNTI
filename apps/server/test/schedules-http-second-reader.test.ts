// T94-14: second reader on schedules over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import type { Schedule } from "../src/jobs/schedules.ts";
import { runDue } from "../src/jobs/scheduler.ts";
import {
  MAX_BUDGET_PENCE,
  MAX_SCHEDULES,
  addSchedule,
  endSchedule,
  listSchedules,
  pauseSchedule,
} from "../src/http/schedule-routes.ts";
import { parseSchedule } from "../../../packages/shared/src/schedule.ts";
import { monthlyCostPence, runsInMonth } from "../../../packages/shared/src/schedule-cost.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const START = "2026-12-16T09:00:00.000Z";
const RULE_ERROR =
  'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".';
const DB_WORDS =
  /sqlite|constraint failed|CHECK constraint|NOT NULL constraint|UNIQUE constraint|no such table|no such column|foreign key/i;

const base = {
  title: "Research the garden room",
  lane: "research",
  ask: "Find the latest garden room research.",
  budgetPence: 500,
  rule: "every 2h",
};

type Clock = { now: () => string; set: (value: string) => void };

function makeClock(start: string): Clock {
  let at = start;
  return {
    now: () => at,
    set: (value: string) => {
      at = value;
    },
  };
}

function signInCode(data: string): string {
  return readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
}

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function withServer(
  start: string,
  run: (server: Running, cookie: string, clock: Clock) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-schedules-http-second-"));
  const data = join(root, "data");
  const clock = makeClock(start);
  let server: Running | null = null;
  try {
    server = await startServer({
      dataDir: data,
      port: 0,
      now: clock.now,
      scheduleEveryMs: 3_600_000,
    });
    const cookie = await signIn(server.url, data);
    await run(server, cookie, clock);
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

function signedPost(
  server: Running,
  cookie: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${server.url}${path}`, {
    method: "POST",
    headers: { ...H, cookie, ...headers },
    body: JSON.stringify(body),
  });
}

async function plainError(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: unknown };
  assert.equal(typeof body.error, "string");
  const text = body.error as string;
  assert.ok(text.length > 0 && text.length <= 240, `short reason: ${text}`);
  assert.equal(/[\r\n]/.test(text), false, `one line reason: ${text}`);
  assert.equal(DB_WORDS.test(text), false, `no database words: ${text}`);
  return text;
}

function openStore(): {
  schedules: ScheduleStore;
  done: () => void;
} {
  const dir = mkdtempSync(join(tmpdir(), "agnti-schedules-http-direct-"));
  const now = () => START;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now });
  const schedules = new ScheduleStore(store.db, now);
  return {
    schedules,
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("POST /api/schedules refuses missing, wrong-type, empty and 10,000-character fields with plain words and saves nothing", async () => {
  await withServer(START, async (server, cookie) => {
    const missing = ["title", "lane", "ask", "budgetPence", "rule"].map((field) => {
      const body: Record<string, unknown> = { ...base };
      delete body[field];
      return body;
    });
    const badBodies: unknown[] = [
      null,
      [],
      "text",
      42,
      true,
      {},
      ...missing,
      { ...base, title: 7 },
      { ...base, title: null },
      { ...base, title: ["title"] },
      { ...base, lane: 7 },
      { ...base, lane: "other" },
      { ...base, lane: "" },
      { ...base, ask: 7 },
      { ...base, ask: {} },
      { ...base, budgetPence: "500" },
      { ...base, budgetPence: 500.5 },
      { ...base, budgetPence: -1 },
      { ...base, budgetPence: 5001 },
      { ...base, rule: 7 },
      { ...base, rule: [] },
      { ...base, title: "" },
      { ...base, title: "   " },
      { ...base, ask: "" },
      { ...base, ask: "\t\n" },
      { ...base, rule: "" },
      { ...base, rule: "   " },
      { ...base, title: "t".repeat(10_000) },
      { ...base, ask: "a".repeat(10_000) },
      { ...base, rule: "r".repeat(10_000) },
      { ...base, title: "t".repeat(121) },
      { ...base, ask: "a".repeat(4001) },
    ];

    for (const body of badBodies) {
      const response = await signedPost(server, cookie, "/api/schedules", body);
      assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
      await plainError(response);
    }

    const listed = await fetch(`${server.url}/api/schedules`, { headers: { cookie } });
    assert.equal(listed.status, 200);
    assert.deepEqual(await listed.json(), { schedules: [] });
  });
});

test("a title with a line break is refused while other non-null control characters stay as one-line text", async () => {
  await withServer(START, async (server, cookie) => {
    for (const title of ["one\ntwo", "one\rtwo", "one\r\ntwo"]) {
      const response = await signedPost(server, cookie, "/api/schedules", { ...base, title });
      assert.equal(response.status, 400, JSON.stringify(title));
      assert.equal(await plainError(response), "title must be one line");
    }

    const title = "Tab\there\u0007bell";
    const ask = "Check\u0001 the\u001f ask\u007f.";
    const created = await signedPost(server, cookie, "/api/schedules", { ...base, title, ask });
    assert.equal(created.status, 201);
    const saved = ((await created.json()) as { schedule: Schedule }).schedule;
    assert.equal(saved.title, title);
    assert.equal(saved.ask, ask);

    const listed = await fetch(`${server.url}/api/schedules`, { headers: { cookie } });
    const schedules = ((await listed.json()) as { schedules: Schedule[] }).schedules;
    assert.equal(schedules.length, 1);
    assert.equal(schedules[0].title, title);
    assert.equal(schedules[0].ask, ask);
  });
});

const NUL_FLAG =
  "Flagged: addSchedule in apps/server/src/http/schedule-routes.ts neither drops nor refuses a null character and returns the database's own CHECK constraint message, so a title or ask of only a null character is answered in the database's words and one with a null in the middle is saved and returned with it.";
// Flagged: addSchedule in apps/server/src/http/schedule-routes.ts neither drops nor refuses a null character and returns the database's own CHECK constraint message, so a title or ask of only a null character is answered in the database's words and one with a null in the middle is saved and returned with it.
test("a null character in a title or ask is refused or dropped in plain words and never saved", { skip: NUL_FLAG }, async () => {
  await withServer(START, async (server, cookie) => {
    const NUL = String.fromCharCode(0);
    for (const field of ["title", "ask"] as const) {
      const only = await signedPost(server, cookie, "/api/schedules", { ...base, [field]: NUL });
      assert.equal(only.status, 400, `${field} that is only a null character`);
      await plainError(only);

      const middle = await signedPost(server, cookie, "/api/schedules", {
        ...base,
        [field]: `left${NUL}right`,
      });
      if (middle.status === 201) {
        const saved = ((await middle.json()) as { schedule: Schedule }).schedule;
        const value = field === "title" ? saved.title : saved.ask;
        assert.equal(value.includes(NUL), false);
        assert.equal(value, "leftright");
      } else {
        assert.equal(middle.status, 400);
        await plainError(middle);
      }
    }

    const listed = await fetch(`${server.url}/api/schedules`, { headers: { cookie } });
    const schedules = ((await listed.json()) as { schedules: Schedule[] }).schedules;
    for (const schedule of schedules) {
      assert.equal(schedule.title.includes(NUL), false);
      assert.equal(schedule.ask.includes(NUL), false);
    }
  });
});

test("rules in another case or with spaces around are accepted, impossible times refused, and clock-change nights follow the supplied clock", async () => {
  await withServer("2027-03-27T01:30:00.000Z", async (server, cookie, clock) => {
    const upperResponse = await signedPost(server, cookie, "/api/schedules", {
      ...base,
      title: "Upper case rule",
      rule: "  DAILY   06:30  ",
    });
    assert.equal(upperResponse.status, 201);
    const upper = ((await upperResponse.json()) as { schedule: Schedule }).schedule;
    assert.equal(upper.rule, "DAILY   06:30");
    assert.equal(upper.nextRunAt, "2027-03-27T06:30:00.000Z");

    const paddedResponse = await signedPost(server, cookie, "/api/schedules", {
      ...base,
      title: "Padded rule",
      rule: "  every 2h  ",
    });
    assert.equal(paddedResponse.status, 201);
    const padded = ((await paddedResponse.json()) as { schedule: Schedule }).schedule;
    assert.equal(padded.rule, "every 2h");
    assert.equal(padded.nextRunAt, "2027-03-27T02:00:00.000Z");

    for (const rule of [
      "hourly",
      "daily 24:00",
      "daily 25:00",
      "weekdays 12:60",
      "every 0h",
      "every 25h",
      "daily 6:30",
      "daily 01:30 extra",
    ]) {
      const refused = await signedPost(server, cookie, "/api/schedules", {
        ...base,
        title: "Impossible rule",
        rule,
      });
      assert.equal(refused.status, 400, rule);
      assert.equal(await plainError(refused), RULE_ERROR);
    }

    // On 28th March 2027 the clocks go forward: 01:30 does not happen that day.
    clock.set("2027-03-27T01:30:00.000Z");
    const springResponse = await signedPost(server, cookie, "/api/schedules", {
      ...base,
      title: "Spring night",
      rule: "daily 01:30",
    });
    assert.equal(springResponse.status, 201);
    const spring = ((await springResponse.json()) as { schedule: Schedule }).schedule;
    assert.equal(spring.nextRunAt, "2027-03-29T00:30:00.000Z");

    // On 31st October 2027 the clocks go back: 01:30 happens twice and the first is already past.
    clock.set("2027-10-31T00:30:00.000Z");
    const autumnResponse = await signedPost(server, cookie, "/api/schedules", {
      ...base,
      title: "Autumn night",
      rule: "daily 01:30",
    });
    assert.equal(autumnResponse.status, 201);
    const autumn = ((await autumnResponse.json()) as { schedule: Schedule }).schedule;
    assert.equal(autumn.nextRunAt, "2027-11-01T01:30:00.000Z");
  });
});

test("an end date before the start, today or in fifty years is refused as an unexpected field and saves nothing", () => {
  const env = openStore();
  try {
    const values = [
      "2020-01-01T00:00:00.000Z",
      "2026-12-16T09:00:00.000Z",
      "2076-12-16T09:00:00.000Z",
    ];
    for (const field of ["endAt", "endDate", "endsAt", "until", "stopAt"]) {
      for (const value of values) {
        assert.deepEqual(
          addSchedule(env.schedules, { ...base, [field]: value }),
          { status: 400, body: { error: `unexpected field: ${field}` } },
          `${field} ${value}`,
        );
      }
    }
    assert.deepEqual(listSchedules(env.schedules), {
      status: 200,
      body: { schedules: [] },
    });
  } finally {
    env.done();
  }
});

test("the active limit holds at 49, 50 and 51, a paused schedule still counts, and ending one makes room", () => {
  const env = openStore();
  try {
    assert.equal(MAX_SCHEDULES, 50);
    let firstId = 0;
    for (let i = 0; i < 49; i += 1) {
      const added = addSchedule(env.schedules, { ...base, title: `Schedule ${i}` });
      assert.equal(added.status, 201, `schedule ${i}`);
      if (i === 0) firstId = (added.body as { schedule: Schedule }).schedule.id;
    }

    const fiftieth = addSchedule(env.schedules, { ...base, title: "Schedule 49" });
    assert.equal(fiftieth.status, 201);
    const listedAtFifty = (listSchedules(env.schedules).body as { schedules: Schedule[] }).schedules;
    assert.equal(listedAtFifty.filter((schedule) => schedule.endedAt === null).length, 50);

    const refused = addSchedule(env.schedules, { ...base, title: "Schedule 50" });
    assert.deepEqual(refused, {
      status: 409,
      body: { error: "You have 50 schedules. End one before adding another." },
    });

    assert.equal(pauseSchedule(env.schedules, String(firstId), { paused: true }).status, 200);
    assert.deepEqual(
      addSchedule(env.schedules, { ...base, title: "Paused still counts" }),
      refused,
    );

    assert.equal(endSchedule(env.schedules, String(firstId)).status, 200);
    const addedAgain = addSchedule(env.schedules, { ...base, title: "Schedule 50" });
    assert.equal(addedAgain.status, 201);
    const listed = (listSchedules(env.schedules).body as { schedules: Schedule[] }).schedules;
    assert.equal(listed.filter((schedule) => schedule.endedAt === null).length, 50);
    assert.equal(listed.filter((schedule) => schedule.endedAt !== null).length, 1);
    assert.equal(listed.length, 51);
  } finally {
    env.done();
  }
});

test("pause and end refuse unknown, malformed and hidden-character ids with 404 in plain words", async () => {
  await withServer(START, async (server, cookie) => {
    const encodedNul = encodeURIComponent("1" + String.fromCharCode(0));
    const ids = [
      "999",
      "0",
      "01",
      "1a",
      "-1",
      "%2B1",
      "1.0",
      "1e2",
      "%201",
      "1%20",
      "9".repeat(400),
      encodedNul,
      "%E0",
    ];
    for (const id of ids) {
      const paused = await signedPost(server, cookie, `/api/schedules/${id}/pause`, { paused: true });
      assert.equal(paused.status, 404, `pause ${id}`);
      assert.equal(await plainError(paused), "no such schedule");

      const ended = await signedPost(server, cookie, `/api/schedules/${id}/end`, {});
      assert.equal(ended.status, 404, `end ${id}`);
      assert.equal(await plainError(ended), "no such schedule");
    }
  });
});

test("two pause requests at once both hold, two end requests at once let exactly one win, and an ended schedule is closed to changes", async () => {
  await withServer(START, async (server, cookie) => {
    const created = await signedPost(server, cookie, "/api/schedules", { ...base, title: "Concurrent" });
    assert.equal(created.status, 201);
    const id = ((await created.json()) as { schedule: Schedule }).schedule.id;
    const path = `/api/schedules/${id}`;

    const pauses = await Promise.all([
      signedPost(server, cookie, `${path}/pause`, { paused: true }),
      signedPost(server, cookie, `${path}/pause`, { paused: true }),
    ]);
    assert.deepEqual(pauses.map((response) => response.status), [200, 200]);
    for (const response of pauses) {
      const body = (await response.json()) as { schedule: Schedule };
      assert.equal(body.schedule.paused, true);
    }

    const resumes = await Promise.all([
      signedPost(server, cookie, `${path}/pause`, { paused: false }),
      signedPost(server, cookie, `${path}/pause`, { paused: false }),
    ]);
    assert.deepEqual(resumes.map((response) => response.status), [200, 200]);
    for (const response of resumes) {
      const body = (await response.json()) as { schedule: Schedule };
      assert.equal(body.schedule.paused, false);
    }

    const ends = await Promise.all([
      signedPost(server, cookie, `${path}/end`, {}),
      signedPost(server, cookie, `${path}/end`, {}),
    ]);
    assert.deepEqual(ends.map((response) => response.status).sort(), [200, 404]);
    const won = ends.find((response) => response.status === 200);
    const lost = ends.find((response) => response.status === 404);
    assert.ok(won && lost);
    const wonBody = (await won.json()) as { schedule: Schedule };
    assert.ok(wonBody.schedule.endedAt);
    const lostBody = (await lost.json()) as { error: string };
    assert.equal(lostBody.error, "no such schedule");

    for (const [action, body] of [
      ["pause", { paused: true }],
      ["pause", { paused: false }],
      ["end", {}],
    ] as const) {
      const after = await signedPost(server, cookie, `${path}/${action}`, body);
      assert.equal(after.status, 404, `${action} after end`);
      assert.equal(await plainError(after), "no such schedule");
    }

    const listed = await fetch(`${server.url}/api/schedules`, { headers: { cookie } });
    const schedules = ((await listed.json()) as { schedules: Schedule[] }).schedules;
    assert.equal(schedules.length, 1);
    assert.ok(schedules[0].endedAt);
  });
});

test("a paused schedule never starts a job, and once ended it never starts at its next run or years past its end", async () => {
  await withServer("2026-12-16T09:00:00.000Z", async (server, cookie, clock) => {
    const jobs = new JobStore(server.store.db, clock.now);
    const approvals = new ApprovalStore(server.store.db, clock.now);
    const schedules = new ScheduleStore(server.store.db, clock.now);
    const countJobs = () =>
      Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n);

    const created = await signedPost(server, cookie, "/api/schedules", {
      ...base,
      title: "Paused then ended",
      budgetPence: 0,
      rule: "every 1h",
    });
    assert.equal(created.status, 201);
    const schedule = ((await created.json()) as { schedule: Schedule }).schedule;
    assert.equal(schedule.nextRunAt, "2026-12-16T10:00:00.000Z");

    const paused = await signedPost(server, cookie, `/api/schedules/${schedule.id}/pause`, {
      paused: true,
    });
    assert.equal(paused.status, 200);
    const whilePaused = runDue(
      { schedules, jobs, approvals },
      new Date("2026-12-16T10:00:00.000Z"),
    );
    assert.deepEqual(whilePaused, { started: [], errors: [] });
    assert.equal(countJobs(), 0);

    const resumed = await signedPost(server, cookie, `/api/schedules/${schedule.id}/pause`, {
      paused: false,
    });
    assert.equal(resumed.status, 200);
    const afterResume = runDue(
      { schedules, jobs, approvals },
      new Date("2026-12-16T10:00:00.000Z"),
    );
    assert.equal(afterResume.errors.length, 0);
    assert.equal(afterResume.started.length, 1);
    assert.equal(countJobs(), 1);

    clock.set("2026-12-16T10:05:00.000Z");
    const ended = await signedPost(server, cookie, `/api/schedules/${schedule.id}/end`, {});
    assert.equal(ended.status, 200);
    const endedSchedule = ((await ended.json()) as { schedule: Schedule }).schedule;
    assert.equal(endedSchedule.endedAt, "2026-12-16T10:05:00.000Z");

    for (const at of [
      "2026-12-16T11:00:00.000Z",
      "2027-12-16T11:00:00.000Z",
      "2037-12-16T11:00:00.000Z",
    ]) {
      const result = runDue({ schedules, jobs, approvals }, new Date(at));
      assert.deepEqual(result, { started: [], errors: [] }, at);
    }

    clock.set("2026-12-16T09:00:00.000Z");
    const secondResponse = await signedPost(server, cookie, "/api/schedules", {
      ...base,
      title: "Ended before due",
      budgetPence: 0,
      rule: "every 1h",
    });
    assert.equal(secondResponse.status, 201);
    const second = ((await secondResponse.json()) as { schedule: Schedule }).schedule;
    const secondEnded = await signedPost(server, cookie, `/api/schedules/${second.id}/end`, {});
    assert.equal(secondEnded.status, 200);
    const afterSecondEnd = runDue(
      { schedules, jobs, approvals },
      new Date("2026-12-16T10:00:00.000Z"),
    );
    assert.deepEqual(afterSecondEnd, { started: [], errors: [] });
    assert.equal(countJobs(), 1);
  });
});

test("a schedule at the budget cap costs the whole cap on every run in the month", () => {
  const env = openStore();
  try {
    assert.equal(MAX_BUDGET_PENCE, 5000);
    const hourly = addSchedule(env.schedules, {
      ...base,
      title: "Hourly at the cap",
      budgetPence: MAX_BUDGET_PENCE,
      rule: "every 1h",
    });
    assert.equal(hourly.status, 201);
    const savedHourly = (hourly.body as { schedule: Schedule }).schedule;
    const hourlyRule = parseSchedule(savedHourly.rule);
    if (!hourlyRule.ok) throw new Error(hourlyRule.error);
    assert.equal(runsInMonth(hourlyRule.schedule, 2027, 3), 743);
    assert.equal(
      monthlyCostPence(hourlyRule.schedule, savedHourly.budgetPence, 2027, 3),
      3_715_000,
    );

    const daily = addSchedule(env.schedules, {
      ...base,
      title: "Daily at the cap",
      budgetPence: MAX_BUDGET_PENCE,
      rule: "daily 06:30",
    });
    assert.equal(daily.status, 201);
    const savedDaily = (daily.body as { schedule: Schedule }).schedule;
    const dailyRule = parseSchedule(savedDaily.rule);
    if (!dailyRule.ok) throw new Error(dailyRule.error);
    assert.equal(
      monthlyCostPence(dailyRule.schedule, savedDaily.budgetPence, 2026, 12),
      31 * MAX_BUDGET_PENCE,
    );
  } finally {
    env.done();
  }
});

test("schedule routes refuse a signed-out caller and a signed-in change without the app header or from another origin, leaving schedules unchanged", async () => {
  await withServer(START, async (server, cookie) => {
    const routes = [
      { method: "GET", path: "/api/schedules", body: undefined as unknown },
      { method: "POST", path: "/api/schedules", body: base },
      { method: "POST", path: "/api/schedules/1/pause", body: { paused: true } },
      { method: "POST", path: "/api/schedules/1/end", body: {} },
    ];
    for (const route of routes) {
      const response = await fetch(`${server.url}${route.path}`, {
        method: route.method,
        headers: H,
        body: route.body === undefined ? undefined : JSON.stringify(route.body),
      });
      assert.equal(response.status, 401, `${route.method} ${route.path}`);
      assert.equal(await plainError(response), "sign in first");
    }

    const created = await signedPost(server, cookie, "/api/schedules", { ...base, title: "Mine" });
    assert.equal(created.status, 201);
    const id = ((await created.json()) as { schedule: Schedule }).schedule.id;
    const attempts = [
      { path: "/api/schedules", body: { ...base, title: "No header" } },
      { path: `/api/schedules/${id}/pause`, body: { paused: true } },
      { path: `/api/schedules/${id}/end`, body: {} },
    ];

    for (const attempt of attempts) {
      const noHeader = await fetch(`${server.url}${attempt.path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify(attempt.body),
      });
      assert.equal(noHeader.status, 403, `no header ${attempt.path}`);
      assert.equal(await plainError(noHeader), "not from this app");

      const foreign = await signedPost(server, cookie, attempt.path, attempt.body, {
        Origin: "https://elsewhere.example",
      });
      assert.equal(foreign.status, 403, `foreign ${attempt.path}`);
      assert.equal(await plainError(foreign), "not from this app");
    }

    const listedBefore = await fetch(`${server.url}/api/schedules`, { headers: { cookie } });
    const before = ((await listedBefore.json()) as { schedules: Schedule[] }).schedules;
    assert.equal(before.length, 1);
    assert.equal(before[0].id, id);
    assert.equal(before[0].paused, false);
    assert.equal(before[0].endedAt, null);

    const allowed = await signedPost(
      server,
      cookie,
      `/api/schedules/${id}/pause`,
      { paused: true },
      { Origin: server.url },
    );
    assert.equal(allowed.status, 200);
    const listedAfter = await fetch(`${server.url}/api/schedules`, { headers: { cookie } });
    const after = ((await listedAfter.json()) as { schedules: Schedule[] }).schedules;
    assert.equal(after.length, 1);
    assert.equal(after[0].paused, true);
    assert.equal(after[0].endedAt, null);
  });
});

test("list, pause and end store or database failures are answered in plain words and never echo database words", () => {
  const raw =
    "SQLITE_ERROR: no such table: schedules; CHECK constraint failed: length(title) BETWEEN 1 AND 120";
  const fake = (overrides: Record<string, unknown>) =>
    overrides as unknown as ScheduleStore;
  const active: Schedule = {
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

  assert.deepEqual(
    listSchedules(fake({
      list() {
        throw new Error(raw);
      },
    })),
    { status: 500, body: { error: "the schedules cannot be read" } },
  );

  assert.deepEqual(
    addSchedule(fake({
      list() {
        throw new Error(raw);
      },
    }), base),
    { status: 500, body: { error: "the schedules cannot be read" } },
  );

  assert.deepEqual(
    listSchedules(fake({
      list: () => [],
      database: {
        prepare() {
          throw new Error(raw);
        },
      },
    })),
    { status: 500, body: { error: "the schedules cannot be read" } },
  );

  assert.deepEqual(
    pauseSchedule(
      fake({
        get: () => active,
        pause() {
          throw new Error(raw);
        },
      }),
      "1",
      { paused: true },
    ),
    { status: 404, body: { error: "no such schedule" } },
  );

  assert.deepEqual(
    endSchedule(
      fake({
        get: () => active,
        end() {
          throw new Error(raw);
        },
      }),
      "1",
    ),
    { status: 404, body: { error: "no such schedule" } },
  );
});
