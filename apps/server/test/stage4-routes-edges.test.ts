import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import { stage4Route } from "../src/http/stage4-routes.ts";
import type { Stage4Deps } from "../src/http/stage4-routes.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = new Date("2026-12-16T12:00:00Z");
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open(prefix = "agnti-stage4-routes-edges-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const jobs = new JobStore(store.db, clock());
  const approvals = new ApprovalStore(store.db, clock());
  const steps = new StepStore(store.db, clock());
  const schedules = new ScheduleStore(store.db, clock());
  const deps: Stage4Deps = {
    db: store.db,
    jobs,
    approvals,
    steps,
    schedules,
    rulesFile: null,
    workersDir: null,
  };
  const done = () => {
    try {
      store.close();
    } catch {
      // An already closed store is still cleaned up.
    }
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, deps, store, jobs, approvals, steps, schedules, done };
}

function get(deps: Stage4Deps, path: string, now = NOW) {
  return stage4Route(deps, "GET", path, undefined, now);
}

function post(deps: Stage4Deps, path: string, body: unknown, now = NOW) {
  return stage4Route(deps, "POST", path, body, now);
}

const scheduleInput = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 500,
  rule: "every 2h",
};

function scheduleIdOf(result: ReturnType<typeof post>): number {
  assert.equal(result?.status, 201);
  return (result?.body as { schedule: { id: number } }).schedule.id;
}

test("an empty new record gives empty today lists and a quiet brief", () => {
  const { deps, done } = open();
  try {
    assert.deepEqual(get(deps, "/api/today"), {
      status: 200,
      body: {
        approvals: [],
        needsYou: [],
        failed: [],
        running: [],
        stuck: [],
        commitments: [],
      },
    });
    assert.deepEqual(get(deps, "/api/brief"), {
      status: 200,
      body: {
        headline: "Nothing needs you this morning.",
        sections: [],
        madeAt: NOW.toISOString(),
      },
    });
  } finally {
    done();
  }
});

test("a brand-new record lists its first promise, job and approval in today and the brief", () => {
  const { deps, store, jobs, approvals, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge notes" });
    store.save({
      kind: "commitment",
      text: "Pay the invoice today",
      origin: "said",
      sourceId,
    });
    jobs.create({
      id: "job-1",
      title: "Garden survey",
      lane: "research",
      budgetPence: 500,
    });
    approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 500,
      reason: "Survey",
      expiresAt: "2026-12-16T13:00:00.000Z",
    });

    const today = get(deps, "/api/today");
    assert.equal(today?.status, 200);
    const todayBody = today?.body as {
      approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
      running: { id: string; title: string }[];
      commitments: { text: string; due: string | null }[];
    };
    assert.deepEqual(todayBody.approvals, [
      {
        id: "appr-1",
        jobTitle: "Garden survey",
        amountPence: 500,
        expiresAt: "2026-12-16T13:00:00.000Z",
      },
    ]);
    assert.deepEqual(todayBody.running, [
      { id: "job-1", title: "Garden survey" },
    ]);
    assert.equal(todayBody.commitments.length, 1);
    assert.equal(todayBody.commitments[0].text, "Pay the invoice today");
    assert.equal(todayBody.commitments[0].due, "2026-12-16");

    const brief = get(deps, "/api/brief");
    const briefBody = brief?.body as {
      headline: string;
      sections: { title: string; lines: string[] }[];
    };
    assert.equal(briefBody.headline, "2 things need you this morning.");
    assert.deepEqual(briefBody.sections, [
      { title: "Needs your yes", lines: ["£5.00 for Garden survey, by 13:00"] },
      { title: "Due today", lines: ["Pay the invoice today"] },
    ]);
  } finally {
    done();
  }
});

// Fault: a path carrying a query string or fragment missed the brief and today routes instead of ignoring it like the server does.
test("today and the brief ignore extra bodies, query words and fragments", () => {
  const { deps, done } = open();
  try {
    const noisyBody = { unexpected: "ignored", nested: [1, 2, 3] };
    const plainToday = get(deps, "/api/today");
    const plainBrief = get(deps, "/api/brief");

    assert.deepEqual(
      stage4Route(deps, "GET", "/api/today", noisyBody, NOW),
      plainToday,
    );
    assert.deepEqual(
      stage4Route(deps, "GET", "/api/brief", noisyBody, NOW),
      plainBrief,
    );
    assert.deepEqual(
      stage4Route(deps, "GET", "/api/today?extra=1&noise=yes", noisyBody, NOW),
      plainToday,
    );
    assert.deepEqual(
      stage4Route(deps, "GET", "/api/brief?extra=1#fragment", noisyBody, NOW),
      plainBrief,
    );
  } finally {
    done();
  }
});

test("a brief asked for by a signed-out caller is refused with 401", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-stage4-routes-signed-out-"));
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      now: () => NOW.toISOString(),
    });
    for (const path of ["/api/brief", "/api/today"]) {
      const response = await fetch(`${server.url}${path}`, {
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(response.status, 401, path);
      assert.deepEqual(await response.json(), { error: "sign in first" });
    }
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unexpected query words on the server's brief and today routes are ignored", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-stage4-routes-query-"));
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      now: () => NOW.toISOString(),
    });
    const code = readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8").trim();
    const signIn = await fetch(`${server.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(signIn.status, 200);
    const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0];

    const brief = await fetch(
      `${server.url}/api/brief?extra=1&weird=toString`,
      { headers: { cookie }, signal: AbortSignal.timeout(10_000) },
    );
    assert.equal(brief.status, 200);
    const briefBody = (await brief.json()) as { headline: string };
    assert.equal(briefBody.headline, "Nothing needs you this morning.");

    const today = await fetch(
      `${server.url}/api/today?unexpected=__proto__`,
      { headers: { cookie }, signal: AbortSignal.timeout(10_000) },
    );
    assert.equal(today.status, 200);
    assert.deepEqual(await today.json(), {
      approvals: [],
      needsYou: [],
      failed: [],
      running: [],
      stuck: [],
      commitments: [],
      zone: "Europe/London",
    });
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the largest allowed schedule title, ask and budget are accepted and one past each is refused", () => {
  const { deps, done } = open();
  try {
    const largest = post(deps, "/api/schedules", {
      ...scheduleInput,
      title: "t".repeat(120),
      ask: "a".repeat(4000),
      budgetPence: 5000,
    });
    assert.equal(largest?.status, 201);
    const saved = (largest?.body as {
      schedule: { title: string; ask: string; budgetPence: number };
    }).schedule;
    assert.equal(saved.title.length, 120);
    assert.equal(saved.ask.length, 4000);
    assert.equal(saved.budgetPence, 5000);

    const cases: [string, unknown, string][] = [
      ["title", "t".repeat(121), "title must be between 1 and 120 characters"],
      ["ask", "a".repeat(4001), "ask must be between 1 and 4000 characters"],
      ["budgetPence", 5001, "budget must be between 0 and 5000 pence"],
    ];
    for (const [field, value, error] of cases) {
      assert.deepEqual(
        post(deps, "/api/schedules", { ...scheduleInput, [field]: value }),
        { status: 400, body: { error } },
        field,
      );
    }
    const listed = get(deps, "/api/schedules");
    assert.equal(
      (listed?.body as { schedules: unknown[] }).schedules.length,
      1,
    );
  } finally {
    done();
  }
});

test("empty input and every missing schedule field are refused with 400 and nothing is saved", () => {
  const { deps, done } = open();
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
      const body: Record<string, unknown> = { ...scheduleInput };
      delete body[field];
      bodies.push(body);
    }
    for (const body of bodies) {
      const result = post(deps, "/api/schedules", body);
      assert.equal(result?.status, 400);
      assert.equal(typeof (result?.body as { error: unknown }).error, "string");
    }
    const listed = get(deps, "/api/schedules");
    assert.deepEqual(listed, { status: 200, body: { schedules: [] } });
  } finally {
    done();
  }
});

test("wrong types and wrong shapes for every schedule field are refused", () => {
  const { deps, done } = open();
  try {
    const cases: [string, unknown, RegExp][] = [
      ["title", 7, /title must be text/],
      ["title", null, /title must be text/],
      ["title", ["a"], /title must be text/],
      ["title", "   ", /title must be between 1 and 120 characters/],
      ["lane", "other", /lane must be research or build/],
      ["lane", "", /lane must be research or build/],
      ["lane", 7, /lane must be research or build/],
      ["ask", 7, /ask must be text/],
      ["ask", { text: "a" }, /ask must be text/],
      ["ask", "\t\n", /ask must be between 1 and 4000 characters/],
      ["budgetPence", "500", /budget must be a whole number of pence/],
      ["budgetPence", 1.5, /budget must be a whole number of pence/],
      ["budgetPence", Number.NaN, /budget must be a whole number of pence/],
      ["budgetPence", Number.POSITIVE_INFINITY, /budget must be a whole number of pence/],
      ["budgetPence", -1, /budget must be between 0 and 5000 pence/],
      ["budgetPence", 5001, /budget must be between 0 and 5000 pence/],
      ["rule", 7, /rule must be text/],
      ["rule", null, /rule must be text/],
      ["rule", "whenever", /Write a schedule as/],
    ];
    for (const [field, value, pattern] of cases) {
      const result = post(deps, "/api/schedules", { ...scheduleInput, [field]: value });
      assert.equal(result?.status, 400, `${field} wrong shape`);
      assert.match((result?.body as { error: string }).error, pattern);
    }
    const listed = get(deps, "/api/schedules");
    assert.deepEqual(listed, { status: 200, body: { schedules: [] } });
  } finally {
    done();
  }
});

test("quotes, emoji and non-English letters stay intact through schedules, today and the brief", () => {
  const { deps, store, done } = open();
  try {
    const title = 'Zoë\'s "garden" 🎉 日本語 Привет';
    const ask = 'Check café "quotes", 東京 🚀';
    const added = post(deps, "/api/schedules", { ...scheduleInput, title, ask });
    assert.equal(added?.status, 201);
    const schedule = (added?.body as { schedule: { title: string; ask: string } }).schedule;
    assert.equal(schedule.title, title);
    assert.equal(schedule.ask, ask);

    const listed = get(deps, "/api/schedules");
    const schedules = (listed?.body as {
      schedules: { title: string; ask: string }[];
    }).schedules;
    assert.equal(schedules.length, 1);
    assert.equal(schedules[0].title, title);
    assert.equal(schedules[0].ask, ask);

    const sourceId = store.addSource({ kind: "conversation", title: "Edge notes" });
    const text = `${title} today`;
    store.save({ kind: "commitment", text, origin: "said", sourceId });

    const today = get(deps, "/api/today");
    const commitments = (today?.body as {
      commitments: { text: string; due: string | null }[];
    }).commitments;
    assert.equal(commitments.length, 1);
    assert.equal(commitments[0].text, text);

    const brief = get(deps, "/api/brief");
    const briefBody = brief?.body as {
      headline: string;
      sections: { title: string; lines: string[] }[];
    };
    assert.equal(briefBody.headline, "1 thing needs you this morning.");
    assert.deepEqual(briefBody.sections, [
      { title: "Due today", lines: [text] },
    ]);
  } finally {
    done();
  }
});

test("names such as toString and __proto__ used as keys are refused and plain values are kept", () => {
  const { deps, jobs, done } = open();
  try {
    for (const key of ["toString", "__proto__", "constructor", "hasOwnProperty"]) {
      const body = JSON.parse(
        `{"title":"Title","lane":"research","ask":"Ask","budgetPence":0,"rule":"every 2h",${JSON.stringify(key)}:true}`,
      ) as unknown;
      assert.deepEqual(post(deps, "/api/schedules", body), {
        status: 400,
        body: { error: `unexpected field: ${key}` },
      });
    }

    const added = post(deps, "/api/schedules", {
      ...scheduleInput,
      title: "__proto__",
      ask: "toString",
    });
    assert.equal(added?.status, 201);
    const schedule = (added?.body as {
      schedule: { title: string; ask: string };
    }).schedule;
    assert.equal(schedule.title, "__proto__");
    assert.equal(schedule.ask, "toString");

    jobs.create({
      id: "constructor",
      title: "__proto__",
      lane: "build",
      budgetPence: 0,
    });
    const detail = get(deps, "/api/jobs/constructor");
    assert.equal(detail?.status, 200);
    assert.equal((detail?.body as { job: { id: string; title: string } }).job.id, "constructor");
    assert.equal((detail?.body as { job: { id: string; title: string } }).job.title, "__proto__");
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  } finally {
    done();
  }
});

test("a missing job gives 404 and a malformed escape in a job or schedule path gives 400", () => {
  const { deps, done } = open();
  try {
    assert.deepEqual(get(deps, "/api/jobs/no-such-job"), {
      status: 404,
      body: { error: "no such job" },
    });
    assert.deepEqual(get(deps, "/api/jobs/%E0"), {
      status: 400,
      body: { error: "bad path" },
    });
    assert.deepEqual(post(deps, "/api/jobs/%E0", undefined), {
      status: 400,
      body: { error: "bad path" },
    });
    for (const action of ["pause", "end"]) {
      assert.deepEqual(
        post(deps, `/api/schedules/%E0/${action}`, { paused: true }),
        { status: 400, body: { error: "bad path" } },
        action,
      );
    }
  } finally {
    done();
  }
});

test("every known route refuses a wrong method with 405 and an unknown path gives null", () => {
  const { deps, done } = open();
  try {
    const wrong: [string, string][] = [
      ["POST", "/api/today"],
      ["DELETE", "/api/brief"],
      ["PUT", "/api/schedules"],
      ["DELETE", "/api/rules"],
      ["POST", "/api/workers"],
      ["POST", "/api/jobs/job-1"],
      ["GET", "/api/schedules/1/pause"],
      ["GET", "/api/schedules/1/end"],
    ];
    for (const [method, path] of wrong) {
      assert.deepEqual(
        stage4Route(deps, method, path, undefined, NOW),
        { status: 405, body: { error: "method not allowed" } },
        `${method} ${path}`,
      );
    }
    const unknown = [
      "/api/jobs/x/stop",
      "/api/elsewhere",
      "/api/brief/",
      "/api/today/",
      "/api/schedules/1/other",
      "/api/jobs/",
      "/api/schedules//pause",
    ];
    for (const path of unknown) {
      assert.equal(stage4Route(deps, "GET", path, undefined, NOW), null, path);
    }
    const badPaths: unknown[] = [
      null,
      undefined,
      42,
      Symbol("path"),
      {
        toString() {
          throw new Error("hostile path");
        },
      },
    ];
    for (const path of badPaths) {
      assert.equal(
        stage4Route(deps, "GET", path as never, undefined, NOW),
        null,
      );
    }
    assert.deepEqual(
      stage4Route(deps, null as never, "/api/brief", undefined, NOW),
      { status: 405, body: { error: "method not allowed" } },
    );
  } finally {
    done();
  }
});

test("today and the brief answer with a plain error when the record cannot be read", () => {
  const { deps, done } = open();
  try {
    const broken = { ...deps, db: null as never };
    for (const path of ["/api/today", "/api/brief"]) {
      assert.deepEqual(get(broken, path), {
        status: 500,
        body: { error: "the record cannot be read" },
      }, path);
    }
  } finally {
    done();
  }
});

// Fault: a job-detail handler that threw, or missing dependencies, escaped stage4Route instead of returning a plain 500 error.
test("a handler that throws is answered with a plain 500 error instead of throwing", () => {
  const { deps, done } = open();
  try {
    const brokenJobs = {
      ...deps,
      jobs: {
        get() {
          throw new Error("closed record");
        },
      } as never,
    };
    assert.deepEqual(get(brokenJobs, "/api/jobs/job-1"), {
      status: 500,
      body: { error: "the record cannot be read" },
    });

    const hostileJobs = {
      ...deps,
      jobs: {
        get() {
          throw {
            toString() {
              throw new Error("hostile thrown value");
            },
          };
        },
      } as never,
    };
    assert.deepEqual(get(hostileJobs, "/api/jobs/job-1"), {
      status: 500,
      body: { error: "the record cannot be read" },
    });

    assert.deepEqual(
      stage4Route(null as never, "GET", "/api/brief", undefined, NOW),
      { status: 500, body: { error: "the record cannot be read" } },
    );
  } finally {
    done();
  }
});

test("an invalid date or wrong-typed now gives a plain error on today and the brief", () => {
  const { deps, done } = open();
  try {
    const badTimes: unknown[] = [
      new Date("not a date"),
      new Date(8640000000000001),
      null,
      undefined,
      "2026-12-16T12:00:00Z",
      42,
      {},
    ];
    for (const bad of badTimes) {
      for (const path of ["/api/today", "/api/brief"]) {
        assert.deepEqual(
          stage4Route(deps, "GET", path, undefined, bad as never),
          { status: 500, body: { error: "the record cannot be read" } },
          path,
        );
      }
    }
  } finally {
    done();
  }
});

test("hostile schedule bodies with throwing getters or revoked proxies are answered with a plain 400", () => {
  const { deps, done } = open();
  try {
    const hostileKeys = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("hostile keys");
        },
      },
    );
    assert.deepEqual(post(deps, "/api/schedules", hostileKeys), {
      status: 400,
      body: { error: "the request must be an object" },
    });

    const throwingGetter = {
      ...scheduleInput,
      get title(): string {
        throw new Error("hostile title");
      },
    };
    const getterResult = post(deps, "/api/schedules", throwingGetter);
    assert.equal(getterResult?.status, 400);
    assert.equal(typeof (getterResult?.body as { error: unknown }).error, "string");

    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    assert.equal(post(deps, "/api/schedules", revoked.proxy)?.status, 400);
    assert.equal(
      (get(deps, "/api/schedules")?.body as { schedules: unknown[] }).schedules.length,
      0,
    );
  } finally {
    done();
  }
});

test("pause and end through the route check the body, refuse ended schedules and non-canonical ids", () => {
  const { deps, done } = open();
  try {
    const id = scheduleIdOf(post(deps, "/api/schedules", scheduleInput));
    const badBodies: unknown[] = [
      undefined,
      null,
      {},
      [],
      "text",
      42,
      { paused: "yes" },
      { paused: 1 },
      { paused: null },
      { paused: true, extra: true },
    ];
    for (const body of badBodies) {
      const result = post(deps, `/api/schedules/${id}/pause`, body);
      assert.equal(result?.status, 400);
      assert.equal(typeof (result?.body as { error: unknown }).error, "string");
    }

    const paused = post(deps, `/api/schedules/${id}/pause`, { paused: true });
    assert.equal(paused?.status, 200);
    assert.equal(
      (paused?.body as { schedule: { paused: boolean } }).schedule.paused,
      true,
    );

    const ended = post(deps, `/api/schedules/${id}/end`, {});
    assert.equal(ended?.status, 200);
    assert.ok((ended?.body as { schedule: { endedAt: string | null } }).schedule.endedAt);

    assert.deepEqual(
      post(deps, `/api/schedules/${id}/pause`, { paused: false }),
      { status: 404, body: { error: "no such schedule" } },
    );
    assert.deepEqual(post(deps, `/api/schedules/${id}/end`, {}), {
      status: 404,
      body: { error: "no such schedule" },
    });

    for (const missing of ["999", "0", "01", "1a", "-1", "1.0", " 1", "1 "]) {
      assert.deepEqual(
        post(deps, `/api/schedules/${missing}/pause`, { paused: true }),
        { status: 404, body: { error: "no such schedule" } },
        missing,
      );
      assert.deepEqual(
        post(deps, `/api/schedules/${missing}/end`, {}),
        { status: 404, body: { error: "no such schedule" } },
        missing,
      );
    }
  } finally {
    done();
  }
});

test("the same call twice gives the same answer for every read route", () => {
  const { deps, store, jobs, approvals, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge notes" });
    store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId,
    });
    jobs.create({
      id: "job-1",
      title: "Garden survey",
      lane: "research",
      budgetPence: 500,
    });
    approvals.create({
      id: "appr-1",
      jobId: "job-1",
      amountPence: 500,
      reason: "Survey",
      expiresAt: "2026-12-16T13:00:00.000Z",
    });
    scheduleIdOf(post(deps, "/api/schedules", scheduleInput));

    for (const path of [
      "/api/today",
      "/api/brief",
      "/api/schedules",
      "/api/rules",
      "/api/workers",
      "/api/jobs/job-1",
    ]) {
      const first = get(deps, path);
      const second = get(deps, path);
      assert.deepEqual(second, first, path);
    }

    const invalid = { ...scheduleInput, rule: "whenever" };
    assert.deepEqual(
      post(deps, "/api/schedules", invalid),
      post(deps, "/api/schedules", invalid),
    );
  } finally {
    done();
  }
});

test("two calls at once give the same answers and distinct saved schedules", async () => {
  const { deps, store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge notes" });
    store.save({
      kind: "commitment",
      text: "Pay the invoice today",
      origin: "said",
      sourceId,
    });

    const [firstBrief, secondBrief] = await Promise.all([
      Promise.resolve().then(() => get(deps, "/api/brief")),
      Promise.resolve().then(() => get(deps, "/api/brief")),
    ]);
    assert.equal(firstBrief?.status, 200);
    assert.deepEqual(secondBrief, firstBrief);

    const [firstToday, secondToday] = await Promise.all([
      Promise.resolve().then(() => get(deps, "/api/today")),
      Promise.resolve().then(() => get(deps, "/api/today")),
    ]);
    assert.equal(firstToday?.status, 200);
    assert.deepEqual(secondToday, firstToday);

    const [firstAdd, secondAdd] = await Promise.all([
      Promise.resolve().then(() =>
        post(deps, "/api/schedules", scheduleInput),
      ),
      Promise.resolve().then(() =>
        post(deps, "/api/schedules", { ...scheduleInput, title: "Second schedule" }),
      ),
    ]);
    assert.equal(firstAdd?.status, 201);
    assert.equal(secondAdd?.status, 201);
    const firstId = (firstAdd?.body as { schedule: { id: number } }).schedule.id;
    const secondId = (secondAdd?.body as { schedule: { id: number } }).schedule.id;
    assert.notEqual(firstId, secondId);
  } finally {
    done();
  }
});

test("a record of five thousand promises gives only fifty in today and the brief", () => {
  const { deps, store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Edge notes" });
    const base = Date.parse("2026-12-16T08:00:00.000Z");
    store.db.exec("BEGIN");
    try {
      const insert = store.db.prepare(
        `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, confidential)
         VALUES ('commitment', ?, 'said', ?, ?, ?, 0)`,
      );
      for (let i = 0; i < 5000; i += 1) {
        const at = new Date(base + i * 1000).toISOString();
        insert.run(`Commitment ${i} today`, sourceId, at, at);
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const today = get(deps, "/api/today");
    const commitments = (today?.body as {
      commitments: { text: string; due: string | null }[];
    }).commitments;
    assert.equal(commitments.length, 50);
    assert.equal(commitments[0].text, "Commitment 4999 today");
    assert.equal(commitments[49].text, "Commitment 4950 today");
    assert.ok(commitments.every((c) => c.due === "2026-12-16"));

    const brief = get(deps, "/api/brief");
    const briefBody = brief?.body as {
      headline: string;
      sections: { title: string; lines: string[] }[];
    };
    assert.equal(briefBody.headline, "50 things need you this morning.");
    assert.deepEqual(briefBody.sections, [
      {
        title: "Due today",
        lines: Array.from({ length: 50 }, (_, i) => `Commitment ${4999 - i} today`),
      },
    ]);
  } finally {
    done();
  }
});

test("an unreadable rules file and missing workers folder give plain states with errors", () => {
  const { dir, deps, done } = open();
  try {
    const missing = {
      ...deps,
      rulesFile: join(dir, "missing-rules.txt"),
      workersDir: join(dir, "missing-workers"),
    };
    assert.deepEqual(get(missing, "/api/rules"), {
      status: 200,
      body: { set: true, rules: [], errors: ["the rules file cannot be read"] },
    });
    assert.deepEqual(get(missing, "/api/workers"), {
      status: 200,
      body: {
        set: true,
        profiles: [],
        errors: ["the profiles folder cannot be read"],
      },
    });
    assert.deepEqual(get(deps, "/api/rules"), {
      status: 200,
      body: { set: false, rules: [], errors: [] },
    });
    assert.deepEqual(get(deps, "/api/workers"), {
      status: 200,
      body: { set: false, profiles: [], errors: [] },
    });
  } finally {
    done();
  }
});

test("a schedule store failure is answered with the plain schedule error", () => {
  const { deps, done } = open();
  try {
    const broken = {
      ...deps,
      schedules: {
        list() {
          throw new Error("closed record");
        },
      } as never,
    };
    assert.deepEqual(get(broken, "/api/schedules"), {
      status: 500,
      body: { error: "the schedules cannot be read" },
    });
    assert.deepEqual(post(broken, "/api/schedules", scheduleInput), {
      status: 500,
      body: { error: "the schedules cannot be read" },
    });

    const brokenLookup = {
      ...deps,
      schedules: {
        get() {
          throw new Error("closed record");
        },
      } as never,
    };
    assert.deepEqual(
      post(brokenLookup, "/api/schedules/1/pause", { paused: true }),
      { status: 404, body: { error: "no such schedule" } },
    );
    assert.deepEqual(post(brokenLookup, "/api/schedules/1/end", {}), {
      status: 404,
      body: { error: "no such schedule" },
    });
  } finally {
    done();
  }
});

test("the fifty schedule ceiling is refused with 409 while an invalid rule still gets 400", () => {
  const { deps, done } = open();
  try {
    for (let i = 0; i < 50; i += 1) {
      assert.equal(
        post(deps, "/api/schedules", {
          ...scheduleInput,
          title: `Schedule ${i}`,
        })?.status,
        201,
      );
    }
    assert.equal(
      post(deps, "/api/schedules", { ...scheduleInput, rule: "whenever" })?.status,
      400,
    );
    assert.deepEqual(post(deps, "/api/schedules", scheduleInput), {
      status: 409,
      body: { error: "You have 50 schedules. End one before adding another." },
    });
    const listed = get(deps, "/api/schedules");
    assert.equal(
      (listed?.body as { schedules: unknown[] }).schedules.length,
      50,
    );
  } finally {
    done();
  }
});
