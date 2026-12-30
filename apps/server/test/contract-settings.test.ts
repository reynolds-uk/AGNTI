// The web app's calls for schedules, model rules, workers, feedback, about and the
// factory, run against a real server on a temporary record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import {
  addSchedule,
  endSchedule,
  listSchedules,
  pauseSchedule,
} from "../../web/src/schedules-api.ts";
import type { FetchLike } from "../../web/src/schedules-api.ts";
import { getRules } from "../../web/src/rules-api.ts";
import { getWorkers } from "../../web/src/profiles-api.ts";
import { sendFeedback } from "../../web/src/feedback-api.ts";
import { getAbout } from "../../web/src/about-api.ts";
import { getFactory } from "../../web/src/factory-api.ts";
import { onSignedOut } from "../../web/src/signed-out.ts";
import type { WorkerProfile } from "../../../packages/shared/src/worker-profile.ts";
import { plainReason } from "../../web/src/went-wrong.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-contract-settings-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  await r.text();
  return cookie;
}

function installWebFetch(base: string, initialCookie: string | null) {
  const real = globalThis.fetch;
  let cookie = initialCookie;
  const requests: string[] = [];
  const wrapped = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    assert.ok(raw.startsWith("/"), `the web app must call a relative address, got ${raw}`);
    const headers = new Headers(init?.headers ?? undefined);
    if (cookie !== null && cookie.length > 0) headers.set("cookie", cookie);
    requests.push(raw);
    const res = await real(new URL(raw, base), { ...init, headers });
    if (initialCookie !== null) {
      const set = res.headers.get("set-cookie");
      if (set !== null) {
        const pair = set.split(";")[0];
        cookie = pair.endsWith("=") ? "" : pair;
      }
    }
    return res;
  };
  globalThis.fetch = wrapped as typeof fetch;
  return {
    requests,
    restore: () => { globalThis.fetch = real; },
    restored: () => globalThis.fetch === real,
  };
}

async function rejectsWith(promise: Promise<unknown>, message: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error, "expected an Error");
    // The server's own words when they say enough, and a whole sentence for its short refusals.
    assert.equal(error.message, plainReason(message));
    return true;
  });
}

const scheduleInput = {
  title: "Research the garden room",
  lane: "research" as const,
  ask: "Find the latest garden room research.",
  budgetPence: 150,
  rule: "every 2h",
};

test("schedules: the web app's calls agree with the server on rows, refusals and wrong states", async () => {
  const t = tmp("schedules");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  let webRestored: (() => boolean) | null = null;
  try {
    const now = "2026-12-23T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => now, scheduleEveryMs: 3_600_000 });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    webRestored = web.restored;

    assert.deepEqual(await listSchedules(), []);

    const made = await addSchedule(scheduleInput);
    assert.equal(typeof made.id, "number");
    assert.ok(made.id > 0);
    assert.equal(made.title, scheduleInput.title);
    assert.equal(made.lane, scheduleInput.lane);
    assert.equal(made.ask, scheduleInput.ask);
    assert.equal(made.budgetPence, scheduleInput.budgetPence);
    assert.equal(made.rule, scheduleInput.rule);
    assert.equal(made.nextRunAt, "2026-12-23T10:00:00.000Z");
    assert.equal(made.lastJobId, null);
    assert.equal(made.paused, false);
    assert.equal(made.createdAt, now);
    assert.equal(made.endedAt, null);
    assert.deepEqual(await listSchedules(), [made]);

    const second = await addSchedule({ ...scheduleInput, title: "Daily garden check", rule: "daily 06:30" });
    assert.equal(second.nextRunAt, "2026-12-24T06:30:00.000Z");

    // Pause, resume and end ignore the schedule the server sends back and read the list instead.
    assert.equal(await pauseSchedule(made.id, true), undefined);
    let rows = await listSchedules();
    assert.equal(rows.find((row) => row.id === made.id)?.paused, true);
    assert.equal(rows.find((row) => row.id === made.id)?.endedAt, null);

    assert.equal(await pauseSchedule(made.id, false), undefined);
    rows = await listSchedules();
    assert.equal(rows.find((row) => row.id === made.id)?.paused, false);

    assert.equal(await endSchedule(made.id), undefined);
    rows = await listSchedules();
    const ended = rows.find((row) => row.id === made.id);
    assert.ok(ended);
    assert.equal(typeof ended.endedAt, "string");
    assert.ok(ended.endedAt);
    assert.equal(rows.find((row) => row.id === second.id)?.endedAt, null);

    await rejectsWith(pauseSchedule(made.id, true), "no such schedule");
    await rejectsWith(endSchedule(made.id), "no such schedule");
    await rejectsWith(pauseSchedule(999999, true), "no such schedule");
    await rejectsWith(endSchedule(999999), "no such schedule");
    await rejectsWith(
      pauseSchedule(second.id, "yes" as unknown as boolean),
      "paused must be true or false",
    );

    await rejectsWith(
      addSchedule({ ...scheduleInput, title: "   " }),
      "title must be between 1 and 120 characters",
    );
    await rejectsWith(
      addSchedule({ ...scheduleInput, ask: "   " }),
      "ask must be between 1 and 4000 characters",
    );
    await rejectsWith(
      addSchedule({ ...scheduleInput, budgetPence: 1.5 }),
      "budget must be a whole number of pence",
    );
    await rejectsWith(
      addSchedule({ ...scheduleInput, budgetPence: 5001 }),
      "budget must be between 0 and 5000 pence",
    );
    await rejectsWith(
      addSchedule({ ...scheduleInput, lane: "other" as "research" }),
      "lane must be research or build",
    );
    await rejectsWith(
      addSchedule({ ...scheduleInput, rule: "whenever" }),
      'Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".',
    );
    await rejectsWith(
      addSchedule({ ...scheduleInput, startAt: "2020-01-01T00:00:00.000Z" } as unknown as typeof scheduleInput),
      "unexpected field: startAt",
    );

    // One active schedule exists; fill to the active limit of 50 so the 51st is refused
    // even though one ended schedule is already kept apart.
    for (let i = 0; i < 49; i++) {
      await addSchedule({ ...scheduleInput, title: `Filled schedule ${i}` });
    }
    rows = await listSchedules();
    assert.equal(rows.filter((row) => row.endedAt === null).length, 50);
    assert.equal(rows.filter((row) => row.endedAt !== null).length, 1);
    await rejectsWith(
      addSchedule({ ...scheduleInput, title: "One too many" }),
      "You have 50 schedules. End one before adding another.",
    );
    assert.equal(await endSchedule(second.id), undefined);
    const afterEnding = await addSchedule({ ...scheduleInput, title: "After ending one" });
    assert.ok(afterEnding.id > 0);

    assert.ok(web.requests.length > 0);
    assert.ok(web.requests.every((path) => path.startsWith("/api/schedules")));
  } finally {
    if (restore) restore();
    if (webRestored) assert.equal(webRestored(), true, "the test put global fetch back");
    if (server) await server.close();
    t.done();
  }
});

test("model rules and workers: the web app's calls agree with the server on content and problem states", async () => {
  const t = tmp("settings");
  const rulesFile = join(t.root, "rules.txt");
  const workersDir = join(t.root, "workers");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  let webRestored: (() => boolean) | null = null;
  try {
    writeFileSync(
      rulesFile,
      [
        "research jobs under £2 use quick/research",
        "build jobs use cheap/build",
        "any jobs use fallback/model",
        "",
      ].join("\n"),
    );
    mkdirSync(workersDir);
    const researcher: WorkerProfile = {
      profileVersion: 1,
      id: "alpha-worker",
      role: "Researcher",
      lane: "research",
      adapter: "local-worker",
      model: "model-1.fast",
      budgetPence: 150,
      timeLimitSeconds: 900,
      mayAskFor: ["more-time", "a-decision"],
    };
    const builder: WorkerProfile = {
      profileVersion: 1,
      id: "beta-worker",
      role: "Builder",
      lane: "build",
      adapter: "local-worker",
      model: null,
      budgetPence: 5000,
      timeLimitSeconds: 60,
      mayAskFor: ["more-budget"],
    };
    writeFileSync(join(workersDir, "beta.json"), JSON.stringify(builder));
    writeFileSync(join(workersDir, "alpha.json"), JSON.stringify(researcher));

    server = await startServer({
      dataDir: t.data,
      port: 0,
      rulesFile,
      workersDir,
      now: () => "2026-12-23T09:00:00.000Z",
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    webRestored = web.restored;

    const rules = await getRules();
    assert.deepEqual(rules, {
      set: true,
      rules: [
        { lane: "research", maxPence: 200, model: "quick/research" },
        { lane: "build", maxPence: null, model: "cheap/build" },
        { lane: "any", maxPence: null, model: "fallback/model" },
      ],
      errors: [],
    });

    // A bad rules file is a state the web app displays, not a thrown error.
    writeFileSync(rulesFile, "please use the good model\n");
    const badRules = await getRules();
    assert.equal(badRules.set, true);
    assert.deepEqual(badRules.rules, []);
    assert.equal(badRules.errors.length, 1);
    assert.match(badRules.errors[0], /^line 1: /);
    assert.match(badRules.errors[0], /is not a rule I understand/);

    writeFileSync(rulesFile, "x".repeat(17 * 1024));
    assert.deepEqual(await getRules(), {
      set: true,
      rules: [],
      errors: ["the rules file is over 16 KB"],
    });

    rmSync(rulesFile);
    assert.deepEqual(await getRules(), {
      set: true,
      rules: [],
      errors: ["the rules file cannot be read"],
    });

    // GET /api/workers also sends set (false when no folder is set, true when set);
    // this app reads only profiles and errors.
    assert.deepEqual(await getWorkers(), { profiles: [researcher, builder], errors: [] });

    writeFileSync(join(workersDir, "broken.json"), "{ not json");
    const withProblem = await getWorkers();
    assert.deepEqual(withProblem.profiles, [researcher, builder]);
    assert.deepEqual(withProblem.errors, ["broken.json: not valid JSON"]);

    rmSync(workersDir, { recursive: true, force: true });
    assert.deepEqual(await getWorkers(), {
      profiles: [],
      errors: ["the profiles folder cannot be read"],
    });

    assert.ok(web.requests.every((path) => path === "/api/rules" || path === "/api/workers"));
  } finally {
    if (restore) restore();
    if (webRestored) assert.equal(webRestored(), true, "the test put global fetch back");
    if (server) await server.close();
    t.done();
  }
});

test("settings with no files set: rules, workers, about and the factory report their off states", async () => {
  const t = tmp("off");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  let webRestored: (() => boolean) | null = null;
  try {
    server = await startServer({
      dataDir: t.data,
      port: 0,
      rulesFile: null,
      workersDir: null,
      factoryFile: null,
      release: null,
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    webRestored = web.restored;

    assert.deepEqual(await getRules(), { set: false, rules: [], errors: [] });
    assert.deepEqual(await getWorkers(), { profiles: [], errors: [] });
    assert.deepEqual(await getAbout(), { release: null, schema: server.store.schemaVersion() });
    assert.deepEqual(await getFactory(), { on: false });

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (webRestored) assert.equal(webRestored(), true, "the test put global fetch back");
    if (server) await server.close();
    t.done();
  }
});

test("feedback, about and the factory: the web app's calls agree with the server on saved data and problems", async () => {
  const t = tmp("feedback-about-factory");
  const factoryFile = join(t.root, "factory.json");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  let webRestored: (() => boolean) | null = null;
  try {
    const now = "2026-12-23T09:00:00.000Z";
    const firstStatus = {
      updatedAt: "2026-12-23T08:30:00.000Z",
      loop: "running",
      today: { passed: 12, failed: 3 },
      tasks: [
        { id: "T31-05", title: "Contract settings", state: "waiting" },
        { id: "T31-06", title: "Another task", state: "passed" },
      ],
    };
    writeFileSync(factoryFile, JSON.stringify(firstStatus));
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => now,
      release: "2026.12.23",
      factoryFile,
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;
    webRestored = web.restored;

    assert.deepEqual(await getAbout(), {
      release: "2026.12.23",
      schema: server.store.schemaVersion(),
    });

    assert.deepEqual(await getFactory(), { on: true, status: firstStatus });

    // The factory is read on each call; fields outside the status shape are dropped.
    const nextStatus = {
      updatedAt: "2026-12-23T08:45:00.000Z",
      loop: "paused",
      today: { passed: 1, failed: 0 },
      tasks: [{ id: "T31-07", title: "Held task", state: "held" }],
    };
    writeFileSync(
      factoryFile,
      JSON.stringify({
        ...nextStatus,
        extra: "drop me",
        today: { passed: 1, failed: 0, skipped: 2 },
        tasks: [{ ...nextStatus.tasks[0], note: "drop me" }],
      }),
    );
    assert.deepEqual(await getFactory(), { on: true, status: nextStatus });

    writeFileSync(factoryFile, '{"broken":');
    assert.deepEqual(await getFactory(), {
      on: true,
      problem: "the factory file is not valid JSON",
    });
    rmSync(factoryFile);
    assert.deepEqual(await getFactory(), {
      on: true,
      problem: "the factory file cannot be read",
    });

    // POST /api/feedback answers 201 with { id }; sendFeedback returns nothing and the note is kept.
    assert.equal(
      await sendFeedback({ kind: "answer", about: "answer-12", note: "It was wrong." }),
      undefined,
    );
    let rows = server.store.db
      .prepare("SELECT kind, about, note, created_at, closed_at FROM feedback ORDER BY id")
      .all() as { kind: string; about: string | null; note: string | null; created_at: string; closed_at: string | null }[];
    assert.deepEqual(rows.map((row) => ({ ...row })), [{
      kind: "answer",
      about: "answer-12",
      note: "It was wrong.",
      created_at: now,
      closed_at: null,
    }]);

    assert.equal(await sendFeedback({ kind: "job", about: "job-7" }), undefined);
    rows = server.store.db
      .prepare("SELECT kind, about, note FROM feedback ORDER BY id")
      .all() as { kind: string; about: string | null; note: string | null; created_at: string; closed_at: string | null }[];
    assert.deepEqual(rows.map((row) => ({ ...row }))[1], { kind: "job", about: "job-7", note: null });

    await rejectsWith(
      sendFeedback({ kind: "screen", about: "   ", note: "ok" }),
      "about must be words",
    );
    await rejectsWith(
      sendFeedback({ kind: "screen", note: "   " }),
      "note must be words",
    );
    await rejectsWith(
      sendFeedback({ kind: "other" as never, note: "Wrong." }),
      "kind must be answer, job or screen",
    );
    await rejectsWith(
      sendFeedback({ kind: "answer", about: "a".repeat(121) }),
      "Keep the about under 120 characters.",
    );
    await rejectsWith(
      sendFeedback({ kind: "screen", note: "n".repeat(501) }),
      "Keep the note under 500 characters.",
    );

    // Fill the day's 100 notes, then the next is refused with the server's plain reason.
    for (let i = 2; i < 100; i++) {
      await sendFeedback({ kind: "screen", note: `note ${i}` });
    }
    await rejectsWith(
      sendFeedback({ kind: "screen", note: "one too many" }),
      "100 notes today is the limit",
    );
    const count = server.store.db.prepare("SELECT COUNT(*) AS n FROM feedback").get() as { n: number };
    assert.equal(Number(count.n), 100);

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (webRestored) assert.equal(webRestored(), true, "the test put global fetch back");
    if (server) await server.close();
    t.done();
  }
});

test("signed out, every settings call becomes an error and tells the app it is signed out", async () => {
  const t = tmp("signed-out");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  let webRestored: (() => boolean) | null = null;
  let stop: (() => void) | null = null;
  try {
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => "2026-12-23T09:00:00.000Z",
    });
    await signIn(server.url, t.data);
    const web = installWebFetch(server.url, null);
    restore = web.restore;
    webRestored = web.restored;

    let told = 0;
    stop = onSignedOut(() => {
      told += 1;
    });

    const calls: Array<{ name: string; run: () => Promise<unknown>; message: string }> = [
      { name: "listSchedules", run: () => listSchedules(), message: "sign in first" },
      { name: "addSchedule", run: () => addSchedule(scheduleInput), message: "sign in first" },
      { name: "pauseSchedule", run: () => pauseSchedule(1, true), message: "sign in first" },
      { name: "endSchedule", run: () => endSchedule(1), message: "sign in first" },
      { name: "getRules", run: () => getRules(), message: "sign in first" },
      { name: "getWorkers", run: () => getWorkers(), message: "sign in first" },
      { name: "getAbout", run: () => getAbout(), message: "sign in first" },
      { name: "getFactory", run: () => getFactory(), message: "sign in first" },
      { name: "sendFeedback", run: () => sendFeedback({ kind: "screen", note: "Wrong." }), message: "You are signed out." },
    ];
    for (const call of calls) {
      const before = told;
      await rejectsWith(call.run(), call.message);
      assert.equal(told, before + 1, `${call.name} tells the app it is signed out`);
    }

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (stop) stop();
    if (restore) restore();
    if (webRestored) assert.equal(webRestored(), true, "the test put global fetch back");
    if (server) await server.close();
    t.done();
  }
});
