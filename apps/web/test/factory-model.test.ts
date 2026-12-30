import test from "node:test";
import assert from "node:assert/strict";
import {
  FACTORY_PROBLEM_CHECK,
  factoryDisplay,
  factoryEntryLine,
  factoryParts,
  GROUP_LIMIT,
  MISSING_DETAILS_WORDS,
  NOT_AVAILABLE_YET,
  doingWords,
  factoryView,
  inboxTaskKnown,
  isOverADayOld,
  loopWords,
  sentHeldTasks,
  sentWaitingTasks,
  taskGroups,
  todayWords,
  updatedWords,
  visibleRows,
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
  await assert.rejects(getFactory(fallback.fetchFn), { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." });
});

test("getFactory rejects a reply it cannot read", async () => {
  const notJson: FetchLike = async () => new Response("plain text", { status: 200 });
  await assert.rejects(getFactory(notJson), { message: "The answer from AGNTI could not be read. Try again." });

  const wrongShape = fakeFetch(200, {
    on: true,
    status: { ...status(), tasks: [{ id: "T22-01", title: "Broken", state: "asleep" }] },
  });
  await assert.rejects(getFactory(wrongShape.fetchFn), { message: "The answer from AGNTI could not be read. Try again." });
});

test("the first line says how the factory is doing for working, idle, paused and stopped loops", () => {
  assert.equal(
    doingWords(status({
      tasks: [],
      running: [{ lane: 1, task: "a", seconds: 10 }, { lane: 2, task: "b", seconds: 20 }],
      queue: { tasks: [{ id: "c", title: "C" }], rest: 8 },
      passesAllTime: 190,
    })),
    "Working: 2 running, 9 waiting, 190 passed.",
  );
  assert.equal(
    doingWords(status({ tasks: [], running: [], queue: { tasks: [], rest: 0 }, passesAllTime: 4 })),
    "Idle: nothing is waiting.",
  );
  assert.equal(doingWords(status({ tasks: [], loop: "stopped" })), "Stopped.");
  assert.equal(
    doingWords(status({ tasks: [], loop: "paused", running: [], queue: { tasks: [], rest: 0 } })),
    "Paused: nothing is waiting.",
  );
});

test("the status view carries lanes, the queue, newest recent results, held tasks and the quiet usage line", () => {
  const updatedAt = "2026-12-18T19:30:00Z";
  const now = new Date("2026-12-18T19:34:00Z");
  const view = factoryView(status({
    updatedAt,
    tasks: [
      { id: "r1", title: "Run one", state: "running" },
      { id: "w1", title: "Wait one", state: "waiting" },
      { id: "f1", title: "Fail one", state: "failed" },
      { id: "f2", title: "Fail two", state: "failed" },
    ],
    running: [{ lane: 1, task: "r1", seconds: 185 }],
    queue: { tasks: [{ id: "w1", title: "Wait one" }], rest: 2 },
    recent: [
      { task: "f1", passed: false, when: "2026-12-18T19:10:00Z", reason: "Tests failed" },
      { task: "p1", passed: true, when: "2026-12-18T19:20:00Z" },
      { task: "f2", passed: false, when: "2026-12-18T19:25:00Z", reason: "The plan was short" },
    ],
    held: [{ id: "h1", title: "Hold one" }],
    heatStopsToday: 1,
    usage: { week: 42, month: 17 },
    passesAllTime: 190,
  }), now);

  assert.equal(view.doing, "Working: 1 running, 3 waiting, 190 passed.");
  assert.equal(view.running?.[0].title, "Run one");
  assert.equal(view.running?.[0].duration, "3m 05s");
  assert.equal(view.waiting?.tasks[0].id, "w1");
  assert.equal(view.waiting?.rest, 2);
  assert.deepEqual(view.recent?.map((item) => item.task), ["f2", "p1", "f1"]);
  assert.equal(view.recent?.[0].reason, "The plan was short");
  assert.equal(view.recent?.[0].passed, false);
  assert.equal(view.recent?.[1].reason, undefined);
  assert.deepEqual(view.held, [{ id: "h1", title: "Hold one" }]);
  assert.match(view.usageLine, /Usage this week 42%, this month 17%/);
  assert.match(view.usageLine, /Heat stops today: 1/);
});

test("missing optional fields leave the parts out and flag the details line", () => {
  const view = factoryView(status(), at(HOUR));
  assert.equal(view.running, null);
  assert.equal(view.waiting, null);
  assert.equal(view.recent, null);
  assert.equal(view.held, null);
  assert.equal(view.heatStopsToday, null);
  assert.equal(view.usage, null);
  assert.equal(view.usageLine, "");
  assert.equal(view.doing, "Idle: nothing is waiting.");
  assert.equal(view.today.words, "Today: 12 passed, 3 failed");
  assert.deepEqual(factoryParts(view), { parts: [], missing: true });
  assert.equal(MISSING_DETAILS_WORDS, "Some details are not in the factory's status file yet.");
  assert.equal(NOT_AVAILABLE_YET, "Not available yet");
});

test("a full status draws every part and needs no details line", () => {
  const view = factoryView(status({
    running: [{ lane: 1, task: "r1", seconds: 10 }],
    queue: { tasks: [{ id: "w1", title: "Wait one" }], rest: 1 },
    recent: [{ task: "f1", passed: true, when: "2026-12-18T19:10:00Z" }],
    held: [{ id: "h1", title: "Hold one" }],
    usage: { week: 42, month: 17 },
    heatStopsToday: 1,
  }), at(HOUR));
  assert.deepEqual(factoryParts(view), {
    parts: ["running", "waiting", "recent", "held", "usage"],
    missing: false,
  });
});

test("each part can be drawn alone while the missing details line is flagged", () => {
  const cases: Array<[string, Partial<FactoryStatus>, string]> = [
    ["running", { running: [{ lane: 1, task: "r1", seconds: 10 }] }, "running"],
    ["waiting", { queue: { tasks: [], rest: 0 } }, "waiting"],
    ["recent", { recent: [] }, "recent"],
    ["held", { held: [] }, "held"],
    ["usage", { usage: { week: 42, month: 17 } }, "usage"],
    ["heat", { heatStopsToday: 1 }, "usage"],
  ];
  for (const [name, field, expected] of cases) {
    const view = factoryView(status(field), at(HOUR));
    assert.deepEqual(factoryParts(view), { parts: [expected], missing: true }, name);
  }

  const usageOnly = factoryView(status({ usage: { week: 42, month: 17 } }), at(HOUR));
  assert.match(usageOnly.usageLine, /Heat stops: Not available yet/);
  const heatOnly = factoryView(status({ heatStopsToday: 1 }), at(HOUR));
  assert.match(heatOnly.usageLine, /Usage: Not available yet/);
});

test("a sent inbox task draws its part even when the status field is absent", () => {
  const view = factoryView(status(), at(HOUR));
  assert.deepEqual(factoryParts(view, 1, 0), { parts: ["waiting"], missing: true });
  assert.deepEqual(factoryParts(view, 0, 1), { parts: ["held"], missing: true });
  assert.deepEqual(factoryParts(view, 1, 1), { parts: ["waiting", "held"], missing: true });
});

test("sent inbox tasks show while not collected, and drop out once the status knows them", () => {
  const current = status({
    tasks: [{ id: "TA-20261225-001", title: "First", state: "waiting" }],
  });
  const inbox = [
    { name: "TA-20261225-001-first.md", title: "First", writtenAt: updatedAt, held: false },
    { name: "TA-20261225-002-second.md", title: "Second", writtenAt: updatedAt, held: false },
    { name: "HOLD-TA-20261225-003-third.md", title: "Third", writtenAt: updatedAt, held: true },
  ];
  assert.deepEqual(sentWaitingTasks(current, inbox).map((task) => task.name), ["TA-20261225-002-second.md"]);
  assert.deepEqual(sentHeldTasks(current, inbox).map((task) => task.name), ["HOLD-TA-20261225-003-third.md"]);
  assert.equal(inboxTaskKnown(current, inbox[0]), true);
  assert.equal(inboxTaskKnown(current, inbox[1]), false);
  assert.equal(visibleRows(Array.from({ length: 12 }, (_, index) => index), false).length, 8);
  assert.equal(GROUP_LIMIT, 8);
  assert.equal(visibleRows(Array.from({ length: 12 }, (_, index) => index), true).length, 12);
});

test("getFactory keeps the extended status fields and drops a malformed optional field on its own", async () => {
  const full = status({
    running: [{ lane: 1, task: "r1", seconds: 185 }],
    queue: { tasks: [{ id: "w1", title: "Wait one" }], rest: 8 },
    recent: [{ task: "f1", passed: false, when: "2026-12-18T19:10:00Z", reason: "Tests failed" }],
    held: [{ id: "h1", title: "Hold one" }],
    heatStopsToday: 1,
    usage: { week: 42, month: 17 },
    passesAllTime: 190,
  });
  const good = fakeFetch(200, { on: true, status: full });
  assert.deepEqual(await getFactory(good.fetchFn), { on: true, status: full });

  const badOptional = fakeFetch(200, {
    on: true,
    status: {
      ...full,
      running: [{ lane: 0, task: "r1", seconds: 1 }],
      queue: { tasks: [], rest: -1 },
      usage: { week: 200, month: 10 },
      extra: "drop me",
    },
  });
  const parsed = await getFactory(badOptional.fetchFn);
  assert.equal(parsed.on, true);
  if (!parsed.on || !("status" in parsed)) throw new Error("expected a status");
  assert.equal(parsed.status.running, undefined);
  assert.equal(parsed.status.queue, undefined);
  assert.equal(parsed.status.usage, undefined);
  assert.equal(parsed.status.held?.length, 1);
  assert.equal(parsed.status.passesAllTime, 190);
});
