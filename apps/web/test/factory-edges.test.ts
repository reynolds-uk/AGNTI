// Edge cases for the factory screen's model and its read-only fetch. The account sheet
// must keep the same shapes and words when a reply is empty, full, odd or wrong.
import test from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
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
import type { FactoryStatus, FactoryTask } from "../src/factory-model.ts";
import { getFactory } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const UPDATED = "2026-12-18T19:30:00Z";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date(Date.parse(UPDATED) + HOUR);
const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

function task(index: number, state: FactoryTask["state"] = "waiting", title = `Task ${index}`): FactoryTask {
  return { id: `T-${index}`, title, state };
}

function status(tasks: FactoryTask[] = []): FactoryStatus {
  return { updatedAt: UPDATED, loop: "running", today: { passed: 12, failed: 3 }, tasks };
}

type Call = { url: string; init: RequestInit };

function reply(body: unknown, code = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status: code,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchFn, calls };
}

test("off leaves the factory sheet closed and gives no entry line", () => {
  assert.deepEqual(factoryDisplay({ on: false }, NOW), { kind: "off" });
  assert.equal(factoryEntryLine({ on: false }), null);
  assert.equal(factoryEntryLine(null), null);
});

test("on with no tasks shows counts and loop words but no groups", () => {
  const display = factoryDisplay({ on: true, status: status([]) }, NOW);

  assert.equal(display.kind, "status");
  if (display.kind !== "status") throw new Error("expected a status");
  assert.deepEqual(display.view.groups, []);
  assert.equal(display.view.today.words, "Today: 12 passed, 3 failed");
  assert.equal(display.view.loopWords, "The loop is running");
  assert.equal(factoryEntryLine({ on: true, status: status([]) }), "The loop is running");
});

test("two hundred tasks are grouped in state order and keep their order", () => {
  const tasks = Array.from({ length: 200 }, (_, i) => task(i, i < 100 ? "waiting" : "passed"));
  const groups = taskGroups(tasks);

  assert.deepEqual(groups.map((group) => group.state), ["waiting", "passed"]);
  assert.deepEqual(groups.map((group) => group.title), ["Waiting", "Passed"]);
  assert.equal(groups[0].tasks.length, 100);
  assert.equal(groups[1].tasks.length, 100);
  assert.deepEqual(groups[0].tasks.map((t) => t.id), tasks.slice(0, 100).map((t) => t.id));
  assert.deepEqual(groups[1].tasks.map((t) => t.id), tasks.slice(100).map((t) => t.id));
  assert.equal(factoryView(status(tasks), NOW).groups.reduce((n, g) => n + g.tasks.length, 0), 200);
});

test("the fetch accepts two hundred tasks and keeps every one in order", async () => {
  const tasks = Array.from({ length: 200 }, (_, i) => task(i, i % 2 === 0 ? "running" : "held"));
  const { fetchFn, calls } = reply({ on: true, status: status(tasks) });

  const result = await getFactory(fetchFn);

  assert.deepEqual(result, { on: true, status: status(tasks) });
  assert.equal(calls.length, 1);
  if (!result.on || !("status" in result)) throw new Error("expected a status");
  assert.equal(result.status.tasks.length, 200);
  assert.deepEqual(result.status.tasks.map((t) => t.id), tasks.map((t) => t.id));
});

// The fetch let a status with more than the 200 tasks the server allows through; that long list now reads as unreadable.
test("one task past the two hundred limit is refused", async () => {
  const tasks = Array.from({ length: 201 }, (_, i) => task(i));
  const { fetchFn } = reply({ on: true, status: status(tasks) });

  await assert.rejects(getFactory(fetchFn), { message: UNREADABLE });
});

test("a problem reply keeps its words and the check on the Record machine", async () => {
  const problem = "the factory file is not valid JSON";
  const display = factoryDisplay({ on: true, problem }, NOW);

  assert.equal(display.kind, "problem");
  if (display.kind !== "problem") throw new Error("expected a problem");
  assert.equal(display.problem, problem);
  assert.equal(display.check, FACTORY_PROBLEM_CHECK);
  assert.match(display.check, /Record machine/);
  assert.equal(factoryEntryLine({ on: true, problem }), "There is a problem with the factory file");
  assert.deepEqual(await getFactory(reply({ on: true, problem }).fetchFn), { on: true, problem });
});

test("extra fields in a status reply are dropped", async () => {
  const kept = task(1, "running", "Kept");
  const raw = {
    on: true,
    ignored: "drop me",
    problem: 7,
    status: {
      ...status([{ ...kept, note: "drop me" }]),
      extra: "drop me",
      today: { passed: 12, failed: 3, skipped: 9 },
    },
  };

  assert.deepEqual(await getFactory(reply(raw).fetchFn), { on: true, status: status([kept]) });
});

test("quotes and backslashes in titles survive the fetch and the grouping", async () => {
  const titles = ['Say "hello"', "It's fine", "a\\b", 'both " and \' here'];
  const { fetchFn } = reply({ on: true, status: status(titles.map((title, i) => task(i, "waiting", title))) });

  const result = await getFactory(fetchFn);

  if (!result.on || !("status" in result)) throw new Error("expected a status");
  assert.deepEqual(result.status.tasks.map((t) => t.title), titles);
  assert.deepEqual(taskGroups(result.status.tasks)[0].tasks.map((t) => t.title), titles);
});

test("emoji and non-English letters in titles survive the fetch and the grouping", async () => {
  const titles = ["Ship 🚀", "café naïve", "建设项目", "Задача", "🌍 done"];
  const { fetchFn } = reply({ on: true, status: status(titles.map((title, i) => task(i, "waiting", title))) });

  const result = await getFactory(fetchFn);

  if (!result.on || !("status" in result)) throw new Error("expected a status");
  assert.deepEqual(result.status.tasks.map((t) => t.title), titles);
  assert.deepEqual(taskGroups(result.status.tasks)[0].tasks.map((t) => t.title), titles);
});

test("a reply that is not JSON is refused with the read error", async () => {
  const fetchFn: FetchLike = async () => new Response("plain text", { status: 200 });

  await assert.rejects(getFactory(fetchFn), { message: UNREADABLE });
});

test("a reply with no on field is refused", async () => {
  const { fetchFn } = reply({ status: status() });
  await assert.rejects(getFactory(fetchFn), { message: UNREADABLE });

  const bare = reply({ on: true });
  await assert.rejects(getFactory(bare.fetchFn), { message: UNREADABLE });
});

test("wrong types at the top of a reply are refused", async () => {
  const bad: unknown[] = ["true", 1, null, [], { on: "true" }, { on: 1 }, { on: null }];
  for (const body of bad) {
    await assert.rejects(getFactory(reply(body).fetchFn), { message: UNREADABLE }, JSON.stringify(body));
  }
});

test("wrong types inside a status are refused", async () => {
  const good = status([task(1)]);
  const bad: unknown[] = [
    { ...good, updatedAt: 123 },
    { ...good, loop: "mystery" },
    { ...good, loop: 7 },
    { ...good, today: { passed: "12", failed: 3 } },
    { ...good, today: { passed: -1, failed: 3 } },
    { ...good, today: { passed: 1.5, failed: 3 } },
    { ...good, today: null },
    { ...good, tasks: {} },
    { ...good, tasks: [{ ...task(1), state: "asleep" }] },
    { ...good, tasks: [{ ...task(1), id: 7 }] },
    { ...good, tasks: [{ ...task(1), title: 7 }] },
    { ...good, tasks: [null] },
  ];
  for (const value of bad) {
    await assert.rejects(getFactory(reply({ on: true, status: value }).fetchFn), { message: UNREADABLE });
  }
});

test("a failed request keeps the server's error words exactly", async () => {
  const words = 'The factory file said "no" 🚀';
  const { fetchFn } = reply({ error: words }, 500);

  await assert.rejects(getFactory(fetchFn), { message: words });
});

test("a failed request without error words names its status code", async () => {
  const empty = reply({}, 503);
  await assert.rejects(getFactory(empty.fetchFn), { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." });

  const blank = reply({ error: "" }, 502);
  await assert.rejects(getFactory(blank.fetchFn), { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." });

  const notJson: FetchLike = async () => new Response("<html>", { status: 500 });
  await assert.rejects(getFactory(notJson), { message: "Something went wrong in AGNTI. Try again in a moment." });
});

test("a 401 signs out once and rejects with the server's error words", async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = reply({ error: "Please sign in again." }, 401);
    await assert.rejects(getFactory(fetchFn), { message: "Please sign in again." });
    assert.equal(signedOutCalls, 1);
  } finally {
    stop();
  }
});

test("a 401 without error words still signs out and names the code", async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const fetchFn: FetchLike = async () => new Response("no", { status: 401 });
    await assert.rejects(getFactory(fetchFn), { message: "You're signed out. Sign in again to continue." });
    assert.equal(signedOutCalls, 1);
  } finally {
    stop();
  }
});

test("repeated fetches read the route again and return the same status", async () => {
  const expected = { on: true as const, status: status([task(1)]) };
  const { fetchFn, calls } = reply(expected);

  assert.deepEqual(await getFactory(fetchFn), expected);
  assert.deepEqual(await getFactory(fetchFn), expected);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0].url, "/api/factory");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "same-origin");

  const tasks = [task(1, "running"), task(2, "passed")];
  const first = taskGroups(tasks);
  const second = taskGroups(tasks);
  assert.deepEqual(first, second);
  assert.equal(tasks.length, 2);
  assert.equal(first[0].tasks.length, 1);
});

test("a failed fetch rejects with its own error and signs nobody out", async () => {
  const reason = "AGNTI did not answer. Try again.";
  const fetchFn: FetchLike = async () => {
    throw new Error(reason);
  };
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    await assert.rejects(getFactory(fetchFn), { message: reason });
    assert.equal(signedOutCalls, 0);
  } finally {
    stop();
  }
});

test("an update at the day boundary is not old, and just past it is", () => {
  const exact = new Date(Date.parse(UPDATED) + DAY);
  const past = new Date(Date.parse(UPDATED) + DAY + 1);

  assert.equal(isOverADayOld(UPDATED, exact), false);
  assert.equal(isOverADayOld(UPDATED, past), true);
  assert.equal(updatedWords(UPDATED, past), `Last updated ${when(new Date(UPDATED))} · over a day old`);
  assert.equal(updatedWords("not a date", past), "Last updated not known");
  assert.equal(isOverADayOld("not a date", past), false);
});

test("all three loop states have plain words", () => {
  assert.equal(loopWords("running"), "The loop is running");
  assert.equal(loopWords("paused"), "The loop is paused");
  assert.equal(loopWords("stopped"), "The loop is stopped");
  assert.equal(factoryView({ ...status(), loop: "paused" }, NOW).loopWords, "The loop is paused");
  assert.equal(todayWords({ passed: 0, failed: 0 }), "Today: 0 passed, 0 failed");
});
