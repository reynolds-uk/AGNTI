import test from "node:test";
import assert from "node:assert/strict";
import {
  FACTORY_PROBLEM_CHECK,
  factoryDisplay,
  factoryEntryLine,
  factoryView,
  isOverADayOld,
  loopWords,
  taskGroups,
  todayWords,
  updatedWords,
} from "../src/factory-model.ts";
import type { FactoryStatus } from "../src/factory-model.ts";
import { when } from "../src/dates.ts";
import { getFactory } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const updatedAt = "2026-12-18T19:30:00Z";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt,
    loop: "running",
    today: { passed: 12, failed: 3 },
    tasks: [],
    ...overrides,
  };
}

function at(offsetMs: number): Date {
  return new Date(Date.parse(updatedAt) + offsetMs);
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

test("tasks are grouped by state, running first, and keep their order within a group", () => {
  const tasks = [
    { id: "p1", title: "Passed one", state: "passed" as const },
    { id: "w1", title: "Waiting one", state: "waiting" as const },
    { id: "r1", title: "Running one", state: "running" as const },
    { id: "h1", title: "Held one", state: "held" as const },
    { id: "f1", title: "Failed one", state: "failed" as const },
    { id: "r2", title: "Running two", state: "running" as const },
  ];

  const groups = taskGroups(tasks);

  assert.deepEqual(
    groups.map((group) => group.state),
    ["running", "waiting", "failed", "held", "passed"],
  );
  assert.deepEqual(
    groups.map((group) => group.title),
    ["Running", "Waiting", "Failed", "Held", "Passed"],
  );
  assert.deepEqual(groups[0].tasks.map((task) => task.id), ["r1", "r2"]);
  assert.deepEqual(groups[1].tasks.map((task) => task.id), ["w1"]);
  assert.deepEqual(groups[2].tasks.map((task) => task.id), ["f1"]);
  assert.deepEqual(groups[3].tasks.map((task) => task.id), ["h1"]);
  assert.deepEqual(groups[4].tasks.map((task) => task.id), ["p1"]);
});

test("states with no tasks are left out of the groups", () => {
  const groups = taskGroups([{ id: "r1", title: "Only one", state: "running" }]);

  assert.deepEqual(groups.map((group) => group.state), ["running"]);
  assert.deepEqual(taskGroups([]), []);
});

test("today counts are written in words", () => {
  assert.equal(todayWords({ passed: 12, failed: 3 }), "Today: 12 passed, 3 failed");
  assert.equal(todayWords({ passed: 0, failed: 0 }), "Today: 0 passed, 0 failed");
});

test("a fresh update shows its date through dates.ts and is not marked old", () => {
  const now = at(HOUR);
  const view = factoryView(status(), now);

  assert.equal(updatedWords(updatedAt, now), `Last updated ${when(new Date(updatedAt))}`);
  assert.equal(view.updated, `Last updated ${when(new Date(updatedAt))}`);
  assert.equal(view.old, false);
  assert.equal(view.updated.includes("over a day old"), false);
  assert.equal(isOverADayOld(updatedAt, now), false);
});

test("an update over a day old says over a day old", () => {
  const now = at(DAY + 1);
  const view = factoryView(status(), now);

  assert.equal(view.old, true);
  assert.equal(view.updated, `Last updated ${when(new Date(updatedAt))} · over a day old`);
  assert.equal(isOverADayOld(updatedAt, now), true);
});

test("exactly a day old is not yet over a day old", () => {
  const now = at(DAY);
  assert.equal(isOverADayOld(updatedAt, now), false);
  assert.equal(factoryView(status(), now).old, false);
});

test("an unreadable updatedAt is shown as not known and not old", () => {
  const now = at(HOUR);
  assert.equal(updatedWords("not a date", now), "Last updated not known");
  assert.equal(isOverADayOld("not a date", now), false);
});

test("each loop state has plain words", () => {
  assert.equal(loopWords("running"), "The loop is running");
  assert.equal(loopWords("paused"), "The loop is paused");
  assert.equal(loopWords("stopped"), "The loop is stopped");
  assert.equal(factoryView(status({ loop: "paused" }), at(HOUR)).loopWords, "The loop is paused");
});

test("the status view carries counts and groups", () => {
  const view = factoryView(
    status({
      today: { passed: 4, failed: 1 },
      tasks: [{ id: "T22-01", title: "Chat keeps its conversation", state: "waiting" }],
    }),
    at(HOUR),
  );

  assert.equal(view.today.passed, 4);
  assert.equal(view.today.failed, 1);
  assert.equal(view.today.words, "Today: 4 passed, 1 failed");
  assert.deepEqual(view.groups.map((group) => group.state), ["waiting"]);
});

test("off is off and has no entry line", () => {
  assert.deepEqual(factoryDisplay({ on: false }, at(HOUR)), { kind: "off" });
  assert.equal(factoryEntryLine({ on: false }), null);
});

test("a problem keeps the given words and says what to check", () => {
  const problem = "the factory file is not valid JSON";
  const display = factoryDisplay({ on: true, problem }, at(HOUR));

  assert.equal(display.kind, "problem");
  if (display.kind !== "problem") throw new Error("expected a problem");
  assert.equal(display.problem, problem);
  assert.equal(display.check, FACTORY_PROBLEM_CHECK);
  assert.match(display.check, /AGNTI_FACTORY_FILE/);
  assert.match(display.check, /Record machine/);
  assert.equal(factoryEntryLine({ on: true, problem }), "There is a problem with the factory file");
});

test("the status display has the view and its entry line names the loop", () => {
  const reply = { on: true as const, status: status() };
  const display = factoryDisplay(reply, at(HOUR));

  assert.equal(display.kind, "status");
  if (display.kind !== "status") throw new Error("expected a status");
  assert.equal(display.view.loopWords, "The loop is running");
  assert.equal(factoryEntryLine(reply), "The loop is running");
});

type Call = { url: string; init: RequestInit };

function fakeFetch(code: number, body?: unknown): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (body === undefined) {
      return new Response(null, { status: code });
    }
    return new Response(JSON.stringify(body), {
      status: code,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchFn, calls };
}

test("getFactory gets /api/factory and returns the status reply", async () => {
  const reply = { on: true, status: status() };
  const { fetchFn, calls } = fakeFetch(200, reply);

  const result = await getFactory(fetchFn);

  assert.deepEqual(result, reply);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/factory");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.headers, undefined);
});

test("getFactory keeps off and problem replies", async () => {
  const off = fakeFetch(200, { on: false });
  assert.deepEqual(await getFactory(off.fetchFn), { on: false });

  const problem = fakeFetch(200, { on: true, problem: "the factory file cannot be read" });
  assert.deepEqual(await getFactory(problem.fetchFn), {
    on: true,
    problem: "the factory file cannot be read",
  });
});

test("getFactory on 401 signs out and throws the server error", async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = fakeFetch(401, { error: "Please sign in again." });

    await assert.rejects(getFactory(fetchFn), { message: "Please sign in again." });
    assert.equal(signedOutCalls, 1);
  } finally {
    stop();
  }
});

test("getFactory on a failed request throws the server error or the status fallback", async () => {
  const words = fakeFetch(500, { error: "The factory could not be read." });
  await assert.rejects(getFactory(words.fetchFn), { message: "The factory could not be read." });

  const fallback = fakeFetch(503, {});
  await assert.rejects(getFactory(fallback.fetchFn), { message: "Something went wrong (503)." });
});

test("getFactory rejects a reply it cannot read", async () => {
  const notJson: FetchLike = async () => new Response("plain text", { status: 200 });
  await assert.rejects(getFactory(notJson), { message: "The reply could not be read." });

  const wrongShape = fakeFetch(200, {
    on: true,
    status: { ...status(), tasks: [{ id: "T22-01", title: "Broken", state: "asleep" }] },
  });
  await assert.rejects(getFactory(wrongShape.fetchFn), { message: "The reply could not be read." });
});
