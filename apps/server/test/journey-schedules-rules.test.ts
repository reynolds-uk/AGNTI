import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import { runDue } from "../src/jobs/scheduler.ts";
import { modelFor } from "../../../packages/shared/src/model-rules.ts";
import {
  addSchedule,
  endSchedule,
  listSchedules,
  pauseSchedule,
} from "../../web/src/schedules-api.ts";
import type { FetchLike } from "../../web/src/schedules-api.ts";
import { getRules } from "../../web/src/rules-api.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-schedules-rules-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function webClient(base: string, cookie: string): FetchLike {
  return async (path, init) => {
    const headers = new Headers(init.headers ?? {});
    headers.set("cookie", cookie);
    return fetch(`${base}${path}`, { ...init, headers });
  };
}

const scheduleInput = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 0,
  rule: "every 2h",
};

// Fault: addSchedule accepted a budget over the 5000-pence limit instead of refusing it with a plain reason.
// Fault: listSchedules left ended schedules out of GET /api/schedules instead of returning them with endedAt set so they stay under Ended.
test("schedules: make, read back, pause, end, list ended apart, and refuse a budget over the limit or an impossible rule with a plain reason", async () => {
  const dir = tmp("schedules");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    const now = "2026-12-23T09:00:00.000Z";
    server = await startServer({ dataDir: dir.data, port: 0, now: () => now, scheduleEveryMs: 3_600_000 });
    const cookie = await signIn(server.url, dir.data);
    const client = webClient(server.url, cookie);

    const made = await addSchedule(scheduleInput, client);
    assert.ok(made.id > 0);
    assert.equal(made.title, scheduleInput.title);
    assert.equal(made.lane, scheduleInput.lane);
    assert.equal(made.ask, scheduleInput.ask);
    assert.equal(made.budgetPence, scheduleInput.budgetPence);
    assert.equal(made.rule, scheduleInput.rule);
    assert.equal(made.paused, false);
    assert.equal(made.endedAt, null);
    assert.equal(made.lastJobId, null);
    assert.equal(made.createdAt, now);
    assert.equal(made.nextRunAt, "2026-12-23T10:00:00.000Z");

    let rows = await listSchedules(client);
    assert.deepEqual(rows.map((row) => row.id), [made.id]);
    assert.deepEqual(rows[0], made);

    const second = await addSchedule(
      { ...scheduleInput, title: "Research the garden bench", rule: "daily 06:30" },
      client,
    );
    assert.equal(second.nextRunAt, "2026-12-24T06:30:00.000Z");

    await pauseSchedule(made.id, true, client);
    rows = await listSchedules(client);
    assert.equal(rows.find((row) => row.id === made.id)?.paused, true);
    assert.equal(rows.find((row) => row.id === made.id)?.endedAt, null);

    await pauseSchedule(made.id, false, client);
    rows = await listSchedules(client);
    assert.equal(rows.find((row) => row.id === made.id)?.paused, false);

    await endSchedule(made.id, client);
    rows = await listSchedules(client);
    const active = rows.filter((row) => row.endedAt === null);
    const ended = rows.filter((row) => row.endedAt !== null);
    assert.deepEqual(active.map((row) => row.id), [second.id]);
    assert.deepEqual(ended.map((row) => row.id), [made.id]);
    assert.ok(ended[0].endedAt);

    await assert.rejects(
      () => pauseSchedule(made.id, true, client),
      { message: "That schedule is not here any more." },
    );
    await assert.rejects(
      () => endSchedule(made.id, client),
      { message: "That schedule is not here any more." },
    );

    await assert.rejects(
      () => addSchedule({ ...scheduleInput, budgetPence: 5001 }, client),
      { message: "budget must be between 0 and 5000 pence" },
    );
    const highest = await addSchedule(
      { ...scheduleInput, title: "Research up to the limit", budgetPence: 5000, rule: "weekdays 07:00" },
      client,
    );
    assert.equal(highest.budgetPence, 5000);

    // A start time in the past is not part of a schedule request, so it is refused with a plain reason.
    await assert.rejects(
      () =>
        addSchedule(
          {
            ...scheduleInput,
            title: "Too late",
            startAt: "2020-01-01T00:00:00.000Z",
          } as unknown as typeof scheduleInput,
          client,
        ),
      (error: unknown) => error instanceof Error && /unexpected field: startAt/.test(error.message),
    );
    for (const rule of ["daily 24:00", "daily 25:00", "weekdays 12:60", "every 0h", "2020-01-01 daily 06:30"]) {
      await assert.rejects(
        () => addSchedule({ ...scheduleInput, title: "Impossible rule", rule }, client),
        (error: unknown) =>
          error instanceof Error && /Write a schedule as/.test(error.message),
      );
    }

    rows = await listSchedules(client);
    assert.equal(rows.length, 3, "refused schedules were not saved");
    assert.equal(rows.filter((row) => row.endedAt !== null).length, 1);
  } finally {
    if (server) await server.close();
    dir.done();
  }
});

// Fault: addSchedule in apps/server/src/http/schedule-routes.ts accepted a title or ask made only of spaces; it now trims them and refuses blank ones with a plain reason.
test("POST /api/schedules refuses a blank title or ask with a plain reason and trims the saved text", async () => {
  const dir = tmp("schedules-spaces");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: dir.data, port: 0 });
    const cookie = await signIn(server.url, dir.data);
    const base = {
      title: "Limits schedule",
      lane: "research",
      ask: "Check limits.",
      budgetPence: 0,
      rule: "every 24h",
    };
    const blanks = ["", "   ", "\t", "\n", "\r\n", "\u00a0", " \t\n\u00a0 "];
    for (const [field, other] of [["title", "ask"], ["ask", "title"]] as const) {
      for (const blank of blanks) {
        const response = await fetch(`${server.url}/api/schedules`, {
          method: "POST",
          headers: { ...H, Origin: server.url, cookie },
          body: JSON.stringify({ ...base, [field]: blank }),
        });
        assert.equal(response.status, 400, `${field} blank ${JSON.stringify(blank)}`);
        const body = (await response.json()) as { error?: string };
        assert.match(body.error ?? "", new RegExp(field), `${field} reason names the field`);
        assert.ok(!(body.error ?? "").includes(other), `${field} reason does not name ${other}`);
      }
    }

    const saved = await fetch(`${server.url}/api/schedules`, {
      method: "POST",
      headers: { ...H, Origin: server.url, cookie },
      body: JSON.stringify({
        ...base,
        title: "  Research the garden room\u00a0",
        ask: "\tCheck the garden room. \n",
      }),
    });
    assert.equal(saved.status, 201);
    const body = (await saved.json()) as { schedule: { title: string; ask: string } };
    assert.equal(body.schedule.title, "Research the garden room");
    assert.equal(body.schedule.ask, "Check the garden room.");

    const rows = await listSchedules(webClient(server.url, cookie));
    assert.equal(rows.length, 1, "blank requests were not saved");
    assert.equal(rows[0].title, "Research the garden room");
  } finally {
    if (server) await server.close();
    dir.done();
  }
});

test("what is due at a given time comes from the supplied clock across midnight, a month end and changes of clocks", async () => {
  const dir = tmp("due");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    let now = "2026-12-31T23:30:00.000Z";
    server = await startServer({
      dataDir: dir.data,
      port: 0,
      now: () => now,
      scheduleEveryMs: 3_600_000,
    });
    const cookie = await signIn(server.url, dir.data);
    const client = webClient(server.url, cookie);
    const schedules = new ScheduleStore(server.store.db, () => now);
    const jobs = new JobStore(server.store.db, () => now);
    const approvals = new ApprovalStore(server.store.db, () => now);

    // Midnight and a month end.
    const midnight = await addSchedule(
      {
        ...scheduleInput,
        title: "After midnight and month end",
        lane: "build",
        ask: "Check the month end.",
        rule: "daily 00:15",
      },
      client,
    );
    assert.equal(midnight.createdAt, "2026-12-31T23:30:00.000Z");
    assert.equal(midnight.nextRunAt, "2027-01-01T00:15:00.000Z");
    assert.deepEqual(schedules.due("2027-01-01T00:14:59.999Z"), []);
    assert.deepEqual(schedules.due("2027-01-01T00:15:00.000Z").map((s) => s.id), [midnight.id]);

    now = "2027-01-01T00:15:00.000Z";
    const first = runDue({ schedules, jobs, approvals }, new Date(now));
    assert.equal(first.errors.length, 0);
    assert.equal(first.started.length, 1);
    const firstJob = jobs.get(first.started[0]);
    assert.ok(firstJob);
    assert.equal(firstJob.title, midnight.title);
    assert.equal(firstJob.lane, "build");
    assert.equal(firstJob.budgetPence, 0);
    assert.equal(firstJob.status, "queued");

    let rows = await listSchedules(client);
    let listed = rows.find((row) => row.id === midnight.id);
    assert.equal(listed?.lastJobId, first.started[0]);
    assert.equal(listed?.nextRunAt, "2027-01-02T00:15:00.000Z");
    await endSchedule(midnight.id, client);

    // The clocks go forward on 28th March 2027: 01:30 does not exist that day.
    now = "2027-03-27T00:00:00.000Z";
    const spring = await addSchedule(
      { ...scheduleInput, title: "Spring forward", rule: "daily 01:30" },
      client,
    );
    assert.equal(spring.nextRunAt, "2027-03-27T01:30:00.000Z");
    now = "2027-03-27T01:30:00.000Z";
    const springFirst = runDue({ schedules, jobs, approvals }, new Date(now));
    assert.equal(springFirst.started.length, 1);
    assert.equal(schedules.get(spring.id)?.nextRunAt, "2027-03-29T00:30:00.000Z");
    assert.deepEqual(schedules.due("2027-03-28T23:59:59.999Z"), []);

    now = "2027-03-29T00:30:00.000Z";
    const springSecond = runDue({ schedules, jobs, approvals }, new Date(now));
    assert.equal(springSecond.started.length, 1);
    assert.equal(schedules.get(spring.id)?.nextRunAt, "2027-03-30T00:30:00.000Z");
    rows = await listSchedules(client);
    listed = rows.find((row) => row.id === spring.id);
    assert.equal(listed?.nextRunAt, "2027-03-30T00:30:00.000Z");
    await endSchedule(spring.id, client);

    // The clocks go back on 31st October 2027: 01:30 happens twice and runs at the first only.
    now = "2027-10-30T00:00:00.000Z";
    const autumn = await addSchedule(
      { ...scheduleInput, title: "Fall back", rule: "daily 01:30" },
      client,
    );
    assert.equal(autumn.nextRunAt, "2027-10-30T00:30:00.000Z");
    now = "2027-10-30T00:30:00.000Z";
    assert.equal(runDue({ schedules, jobs, approvals }, new Date(now)).started.length, 1);
    assert.equal(schedules.get(autumn.id)?.nextRunAt, "2027-10-31T00:30:00.000Z");
    now = "2027-10-31T00:30:00.000Z";
    assert.equal(runDue({ schedules, jobs, approvals }, new Date(now)).started.length, 1);
    assert.equal(schedules.get(autumn.id)?.nextRunAt, "2027-11-01T01:30:00.000Z");
    assert.deepEqual(schedules.due("2027-10-31T01:30:00.000Z"), []);
  } finally {
    if (server) await server.close();
    dir.done();
  }
});

test("model rules: the route shows the loaded rules, five jobs pick models, and changing one sentence changes a pick", async () => {
  const dir = tmp("rules");
  const rulesFile = join(dir.root, "rules.txt");
  const initialRules = [
    "research jobs under £2 use quick/research",
    "build jobs under £5 use cheap/build",
    "any jobs use fallback/model",
  ].join("\n") + "\n";
  writeFileSync(rulesFile, initialRules);

  const jobs = [
    { lane: "research" as const, budgetPence: 100 },
    { lane: "research" as const, budgetPence: 250 },
    { lane: "research" as const, budgetPence: 200 },
    { lane: "build" as const, budgetPence: 499 },
    { lane: "build" as const, budgetPence: 500 },
  ];

  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: dir.data,
      port: 0,
      rulesFile,
      now: () => "2026-12-23T09:00:00.000Z",
    });
    let cookie = await signIn(server.url, dir.data);
    let client = webClient(server.url, cookie);
    let rules = await getRules(client);
    assert.equal(rules.set, true);
    assert.deepEqual(rules.errors, []);
    assert.deepEqual(rules.rules, [
      { lane: "research", maxPence: 200, model: "quick/research" },
      { lane: "build", maxPence: 500, model: "cheap/build" },
      { lane: "any", maxPence: null, model: "fallback/model" },
    ]);
    assert.deepEqual(
      jobs.map((job) => modelFor(rules.rules, job)),
      [
        "quick/research",
        "fallback/model",
        "fallback/model",
        "cheap/build",
        "fallback/model",
      ],
    );

    await server.close();
    server = null;

    // Change one sentence and restart the server so it loads the changed rules.
    writeFileSync(
      rulesFile,
      initialRules.replace("research jobs under £2 use quick/research", "research jobs under £3 use quick/research"),
    );
    server = await startServer({
      dataDir: dir.data,
      port: 0,
      rulesFile,
      now: () => "2026-12-23T09:00:00.000Z",
    });
    cookie = await signIn(server.url, dir.data);
    client = webClient(server.url, cookie);
    rules = await getRules(client);
    assert.equal(rules.errors.length, 0);
    assert.deepEqual(rules.rules[0], { lane: "research", maxPence: 300, model: "quick/research" });
    assert.deepEqual(
      jobs.map((job) => modelFor(rules.rules, job)),
      [
        "quick/research",
        "quick/research",
        "quick/research",
        "cheap/build",
        "fallback/model",
      ],
    );
  } finally {
    if (server) await server.close();
    dir.done();
  }
});

test("model rules: a sentence the reader does not understand is refused at start with its line and reason, and the server still starts with rules off", async () => {
  const dir = tmp("rules-bad");
  const rulesFile = join(dir.root, "rules.txt");
  writeFileSync(
    rulesFile,
    "research jobs under £2 use quick/research\nplease use the good model\n",
  );

  const logged: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map((value) => String(value)).join(" "));
  };

  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    try {
      server = await startServer({
        dataDir: dir.data,
        port: 0,
        rulesFile,
        now: () => "2026-12-23T09:00:00.000Z",
      });
    } finally {
      console.error = originalError;
    }
    assert.ok(server);
    assert.ok(
      logged.some(
        (line) =>
          line.startsWith("model rules off:") &&
          line.includes("line 2:") &&
          line.includes("is not a rule I understand"),
      ),
      "the server logs why the rules are off",
    );

    const cookie = await signIn(server.url, dir.data);
    const client = webClient(server.url, cookie);
    const rules = await getRules(client);
    assert.equal(rules.set, true);
    assert.deepEqual(rules.rules, []);
    assert.equal(rules.errors.length, 1);
    assert.match(rules.errors[0], /^line 2: /);
    assert.match(rules.errors[0], /is not a rule I understand/);

    const health = await fetch(`${server.url}/api/health`);
    assert.equal(health.status, 200);
    const body = (await health.json()) as { ok: boolean };
    assert.equal(body.ok, true);
  } finally {
    console.error = originalError;
    if (server) await server.close();
    dir.done();
  }
});
