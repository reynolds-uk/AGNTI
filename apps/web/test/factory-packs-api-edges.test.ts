// Edge cases for the web app's factory and packs calls: odd replies from the
// server must become plain values or the plain read error, never a raw throw.
import test from "node:test";
import assert from "node:assert/strict";
import {
  getFactory,
  getFactoryTasks,
  holdFactoryTask,
  releaseFactoryTask,
  sendFactoryTask,
} from "../src/factory-api.ts";
import { getPacks } from "../src/packs-api.ts";
import { factoryView } from "../src/factory-model.ts";
import type { FactoryStatus, FactoryTask } from "../src/factory-model.ts";
import { orderPacks } from "../src/packs-model.ts";
import type { PackSummary } from "../src/packs-model.ts";
import { onSignedOut } from "../src/signed-out.ts";

type Call = { url: string; init: RequestInit };
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
const UPDATED = "2026-12-18T19:30:00Z";
const NOW = new Date("2026-12-18T20:30:00Z");
const IMPORTED = "2026-12-16T12:00:00Z";

function task(index: number, overrides: Partial<FactoryTask> = {}): FactoryTask {
  return { id: `T-${index}`, title: `Task ${index}`, state: "waiting", ...overrides };
}

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 2, failed: 1 },
    tasks: [],
    ...overrides,
  };
}

function pack(overrides: Partial<PackSummary> = {}): PackSummary {
  return {
    name: "Field notes",
    files: 2,
    items: 5,
    lastImported: IMPORTED,
    ...overrides,
  };
}

function jsonResponse(body: unknown, code = 200): Response {
  return new Response(JSON.stringify(body), {
    status: code,
    headers: { "Content-Type": "application/json" },
  });
}

function reply(body: unknown, code = 200): FetchLike {
  return async () => jsonResponse(body, code);
}

function rawReply(text: string, code = 200, type = "application/json"): FetchLike {
  return async () => new Response(text, { status: code, headers: { "Content-Type": type } });
}

function customReply(body: unknown, code = 200): FetchLike {
  return async () => ({
    ok: code >= 200 && code < 300,
    status: code,
    json: async () => body,
  } as unknown as Response);
}

function recorded(body: unknown, code = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(body, code);
  };
  return { fetchFn, calls };
}

function watchSignedOut(): { count: () => number; stop: () => void } {
  let calls = 0;
  const stop = onSignedOut(() => {
    calls += 1;
  });
  return { count: () => calls, stop };
}

test("a factory reply with no tasks is accepted and keeps its counts", async () => {
  const expected = { on: true as const, status: status() };

  assert.deepEqual(await getFactory(reply(expected)), expected);
  assert.deepEqual(await getFactory(reply({ on: false })), { on: false });
  assert.deepEqual(
    await getFactory(reply({ on: true, problem: "the factory file cannot be read" })),
    { on: true, problem: "the factory file cannot be read" },
  );
});

test("a factory status at 200 tasks is kept and 201 tasks is refused", async () => {
  const states: FactoryTask["state"][] = ["waiting", "running", "passed", "failed", "held"];
  const tasks = Array.from({ length: 200 }, (_, index) =>
    task(index, { state: states[index % states.length] }),
  );
  const expected = { on: true as const, status: status({ tasks }) };

  const result = await getFactory(reply(expected));
  assert.deepEqual(result, expected);
  if (!result.on || !("status" in result)) throw new Error("expected a status");
  assert.deepEqual(result.status.tasks.map((entry) => entry.id), tasks.map((entry) => entry.id));

  await assert.rejects(
    getFactory(reply({ on: true, status: status({ tasks: [...tasks, task(201)] }) })),
    { message: UNREADABLE },
  );
});

// Fault: the fetch accepted a task title over the 120-character limit the factory status file enforces.
test("a factory task title of 120 characters is kept and 121 characters is refused", async () => {
  const allowed = task(1, { title: "t".repeat(120) });
  const expected = { on: true as const, status: status({ tasks: [allowed] }) };

  assert.deepEqual(await getFactory(reply(expected)), expected);

  const tooLong = task(1, { title: "t".repeat(121) });
  await assert.rejects(
    getFactory(reply({ on: true, status: status({ tasks: [tooLong] }) })),
    { message: UNREADABLE },
  );
});

// Fault: the fetch accepted a task whose id was empty or only spaces.
test("a factory task with an empty or blank id is refused", async () => {
  for (const id of ["", " ", "\t\n"]) {
    const bad = task(1, { id });
    await assert.rejects(
      getFactory(reply({ on: true, status: status({ tasks: [bad] }) })),
      { message: UNREADABLE },
      JSON.stringify(id),
    );
  }
});

// Fault: an empty problem message was returned as a problem instead of an unreadable reply.
test("a factory reply on with empty problem words and no status is refused", async () => {
  await assert.rejects(getFactory(reply({ on: true, problem: "" })), { message: UNREADABLE });
});

test("factory replies with wrong types, shapes or missing fields are refused", async () => {
  const good = status({ tasks: [task(1)] });
  const badReplies: unknown[] = [
    null,
    [],
    "reply",
    7,
    true,
    {},
    { on: null },
    { on: "true" },
    { on: 1 },
    { on: true },
    { on: true, status: null },
    { on: true, status: [] },
    { on: true, status: {} },
    { on: true, problem: 7 },
    { on: true, problem: false },
    { on: true, status: { ...good, updatedAt: 123 } },
    { on: true, status: { ...good, loop: "mystery" } },
    { on: true, status: { ...good, loop: 7 } },
    { on: true, status: { ...good, today: null } },
    { on: true, status: { ...good, today: { passed: "2", failed: 1 } } },
    { on: true, status: { ...good, today: { passed: -1, failed: 1 } } },
    { on: true, status: { ...good, today: { passed: 1.5, failed: 1 } } },
    { on: true, status: { ...good, tasks: null } },
    { on: true, status: { ...good, tasks: {} } },
    { on: true, status: { ...good, tasks: [null] } },
    { on: true, status: { ...good, tasks: [{ ...task(1), id: 7 }] } },
    { on: true, status: { ...good, tasks: [{ ...task(1), title: null }] } },
    { on: true, status: { ...good, tasks: [{ ...task(1), state: "asleep" }] } },
    { on: true, status: { ...good, tasks: ["T-1"] } },
  ];

  for (const value of badReplies) {
    await assert.rejects(getFactory(reply(value)), { message: UNREADABLE }, JSON.stringify(value));
  }
});

test("a factory reply that is not JSON or is empty is refused with the read error", async () => {
  const notJson = rawReply("plain text", 200, "text/plain");
  const brokenJson = rawReply('{"on":true', 200);
  const empty: FetchLike = async () => new Response(null, { status: 204 });

  await assert.rejects(getFactory(notJson), { message: UNREADABLE });
  await assert.rejects(getFactory(brokenJson), { message: UNREADABLE });
  await assert.rejects(getFactory(empty), { message: UNREADABLE });
});

test("a factory status dated in the future is accepted with an unknown freshness warning", async () => {
  const future = status({ updatedAt: "2099-01-01T00:00:00Z", tasks: [task(1)] });
  const result = await getFactory(reply({ on: true, status: future }));

  assert.deepEqual(result, { on: true, status: future });
  if (!result.on || !("status" in result)) throw new Error("expected a status");
  const view = factoryView(result.status, NOW);
  assert.deepEqual(view.fresh, { words: "Updated time unknown", warning: true });
});

// Fault: a 404 from the factory route was thrown as an error instead of saying the factory is not set up.
test("a 404 from the factory route is a plain not set up reply, not an error", async () => {
  const watcher = watchSignedOut();
  try {
    assert.deepEqual(
      await getFactory(reply({ error: "no such address" }, 404)),
      { on: false },
    );
    assert.deepEqual(
      await getFactory(rawReply("<html>not found</html>", 404, "text/html")),
      { on: false },
    );
    assert.equal(watcher.count(), 0);
  } finally {
    watcher.stop();
  }
});

test("a factory 401 signs out once and throws the server words or the status fallback", async () => {
  const watcher = watchSignedOut();
  try {
    await assert.rejects(
      getFactory(reply({ error: "Please sign in again." }, 401)),
      { message: "Please sign in again." },
    );
    assert.equal(watcher.count(), 1);

    await assert.rejects(
      getFactory(reply({ error: "" }, 401)),
      { message: "You're signed out. Sign in again to continue." },
    );
    assert.equal(watcher.count(), 2);

    await assert.rejects(
      getFactory(rawReply("signed out", 401, "text/plain")),
      { message: "You're signed out. Sign in again to continue." },
    );
    assert.equal(watcher.count(), 3);
  } finally {
    watcher.stop();
  }
});

test("a failed factory request keeps the server words or names its status code", async () => {
  const watcher = watchSignedOut();
  const words = 'The factory file said "no" 🚀';
  try {
    await assert.rejects(
      getFactory(reply({ error: words }, 500)),
      { message: words },
    );
    await assert.rejects(
      getFactory(reply({}, 503)),
      { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
    );
    await assert.rejects(
      getFactory(reply({ error: "" }, 502)),
      { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
    );
    await assert.rejects(
      getFactory(rawReply("<html>", 500, "text/html")),
      { message: "Something went wrong in AGNTI. Try again in a moment." },
    );
    assert.equal(watcher.count(), 0);
  } finally {
    watcher.stop();
  }
});

test("a factory network failure rejects with the same error and signs nobody out", async () => {
  const watcher = watchSignedOut();
  const failure = new Error("AGNTI did not answer. Try again.");
  const fetchFn: FetchLike = async () => {
    throw failure;
  };
  try {
    await assert.rejects(getFactory(fetchFn), (error: unknown) => {
      assert.equal(error, failure);
      return true;
    });
    assert.equal(watcher.count(), 0);
  } finally {
    watcher.stop();
  }
});

test("quotes, emoji and non-English letters in factory text survive unchanged", async () => {
  const titles = [
    'Say "hello"',
    "It's a \\ path",
    "Ship 🚀",
    "café naïve",
    "建设项目",
    "Задача",
  ];
  const ids = ['"id"', "id'1", "🚀-2", "编号-3", "Задача-4", "a\\b"];
  const tasks = titles.map((title, index) => task(index, { id: ids[index], title }));
  const expected = { on: true as const, status: status({ tasks }) };

  assert.deepEqual(await getFactory(reply(expected)), expected);

  const problem = 'It\'s "broken" 🚀 — 建設 Задача';
  assert.deepEqual(
    await getFactory(reply({ on: true, problem })),
    { on: true, problem },
  );
});

test("prototype-like names in factory task fields stay plain text", async () => {
  const names = ["toString", "__proto__", "constructor", "valueOf", "hasOwnProperty"];
  const tasks = names.map((name, index) => task(index, { id: name, title: name }));
  const expected = { on: true as const, status: status({ tasks }) };

  assert.deepEqual(await getFactory(reply(expected)), expected);

  const raw = `{"on":true,"__proto__":{"polluted":true},"status":${JSON.stringify(status({ tasks: [task(1)] }))}}`;
  assert.deepEqual(
    await getFactory(rawReply(raw)),
    { on: true, status: status({ tasks: [task(1)] }) },
  );
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("extra fields in a factory status and its tasks are dropped", async () => {
  const kept = task(1, { state: "running", title: "Kept" });
  const raw = {
    on: true,
    ignored: "drop me",
    status: {
      ...status({ tasks: [{ ...kept, note: "drop me" }] }),
      extra: "drop me",
      today: { passed: 2, failed: 1, skipped: 9 },
    },
  };

  assert.deepEqual(await getFactory(reply(raw)), {
    on: true,
    status: status({ tasks: [kept] }),
  });
});

test("repeated factory calls send the same request and give the same answer", async () => {
  const expected = { on: true as const, status: status({ tasks: [task(1, { state: "running" })] }) };
  const { fetchFn, calls } = recorded(expected);

  const first = await getFactory(fetchFn);
  const second = await getFactory(fetchFn);

  assert.deepEqual(first, expected);
  assert.deepEqual(second, expected);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0]?.url, "/api/factory");
  assert.equal(calls[0]?.init.method, "GET");
  assert.equal(calls[0]?.init.credentials, "same-origin");
  assert.equal(calls[0]?.init.body, undefined);
  assert.equal(calls[0]?.init.headers, undefined);
});

test("an empty packs list is accepted and the request is a plain same-origin GET", async () => {
  const { fetchFn, calls } = recorded({ packs: [] });

  assert.deepEqual(await getPacks(fetchFn), []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/packs");
  assert.equal(calls[0]?.init.method, "GET");
  assert.equal(calls[0]?.init.credentials, "same-origin");
  assert.equal(calls[0]?.init.body, undefined);
  assert.equal(calls[0]?.init.headers, undefined);
});

test("a long packs list is returned in server order", async () => {
  const packs = Array.from({ length: 250 }, (_, index) =>
    pack({ name: `Pack ${250 - index}`, files: index, items: index * 2 }),
  );

  assert.deepEqual(await getPacks(reply({ packs })), packs);
});

test("a pack count at Number.MAX_SAFE_INTEGER is kept and one past it is refused", async () => {
  const allowed = pack({
    name: "Huge",
    files: Number.MAX_SAFE_INTEGER,
    items: Number.MAX_SAFE_INTEGER,
  });
  assert.deepEqual(await getPacks(reply({ packs: [allowed] })), [allowed]);

  const tooLarge = Number.MAX_SAFE_INTEGER + 1;
  await assert.rejects(
    getPacks(reply({ packs: [pack({ files: tooLarge })] })),
    { message: UNREADABLE },
  );
  await assert.rejects(
    getPacks(reply({ packs: [pack({ items: tooLarge })] })),
    { message: UNREADABLE },
  );
});

test("negative, fractional and non-finite pack counts are refused", async () => {
  const badCounts = [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const bad of badCounts) {
    await assert.rejects(
      getPacks(customReply({ packs: [pack({ files: bad })] })),
      { message: UNREADABLE },
      `files ${String(bad)}`,
    );
    await assert.rejects(
      getPacks(customReply({ packs: [pack({ items: bad })] })),
      { message: UNREADABLE },
      `items ${String(bad)}`,
    );
  }
});

test("a packs list holding a null or another non-object is refused", async () => {
  const badLists: unknown[] = [
    [null],
    [pack(), null],
    [pack(), "pack"],
    [pack(), 42],
    [pack(), []],
  ];

  for (const packs of badLists) {
    await assert.rejects(getPacks(reply({ packs })), { message: UNREADABLE });
  }
});

test("a pack missing any required field is refused", async () => {
  const missingFields: unknown[] = [
    { files: 2, items: 5, lastImported: IMPORTED },
    { name: "Field notes", items: 5, lastImported: IMPORTED },
    { name: "Field notes", files: 2, lastImported: IMPORTED },
    { name: "Field notes", files: 2, items: 5 },
  ];

  for (const bad of missingFields) {
    await assert.rejects(
      getPacks(reply({ packs: [bad] })),
      { message: UNREADABLE },
      JSON.stringify(bad),
    );
  }
});

test("wrong pack field types and wrong reply shapes are refused", async () => {
  const badReplies: unknown[] = [
    null,
    [],
    ["packs"],
    7,
    "packs",
    true,
    {},
    { packs: null },
    { packs: "none" },
    { packs: {} },
    { packs: 3 },
  ];
  for (const body of badReplies) {
    await assert.rejects(getPacks(reply(body)), { message: UNREADABLE }, JSON.stringify(body));
  }

  const badPacks: unknown[] = [
    null,
    [],
    42,
    "pack",
    { name: 42, files: 2, items: 5, lastImported: IMPORTED },
    { name: null, files: 2, items: 5, lastImported: IMPORTED },
    { name: "Field notes", files: "2", items: 5, lastImported: IMPORTED },
    { name: "Field notes", files: 2, items: null, lastImported: IMPORTED },
    { name: "Field notes", files: 2, items: 5, lastImported: 123 },
    { name: "Field notes", files: 2, items: 5, lastImported: null },
    { name: "Field notes", files: 2, items: 5, lastImported: ["today"] },
  ];
  for (const bad of badPacks) {
    await assert.rejects(
      getPacks(reply({ packs: [bad] })),
      { message: UNREADABLE },
      JSON.stringify(bad),
    );
  }
});

test("a packs reply that is not JSON or is empty is refused with the read error", async () => {
  const notJson = rawReply("plain text", 200, "text/plain");
  const brokenJson = rawReply('{"packs":[', 200);
  const empty: FetchLike = async () => new Response(null, { status: 204 });

  await assert.rejects(getPacks(notJson), { message: UNREADABLE });
  await assert.rejects(getPacks(brokenJson), { message: UNREADABLE });
  await assert.rejects(getPacks(empty), { message: UNREADABLE });
});

test("pack names with a slash, dots, quotes, emoji and non-English letters survive", async () => {
  const names = [
    "team/handbook",
    "v1.2.3",
    "../outside",
    "Café \"Notes\" 🚀",
    "日本語パック",
    "Задача/файл.md",
    "a.b/c.d",
  ];
  const packs = names.map((name, index) =>
    pack({ name, files: index, items: index + 1 }),
  );

  const result = await getPacks(reply({ packs }));
  assert.deepEqual(result, packs);
  assert.deepEqual(result.map((entry) => entry.name), names);
  assert.equal(orderPacks(result).length, names.length);
});

test("prototype-like pack names stay separate entries and keep their counts", async () => {
  const names = ["__proto__", "toString", "constructor", "hasOwnProperty", "prototype"];
  const packs = names.map((name, index) =>
    pack({ name, files: index + 1, items: index + 2 }),
  );

  const result = await getPacks(reply({ packs }));

  assert.equal(result.length, names.length);
  assert.deepEqual(result.map((entry) => entry.name), names);
  assert.deepEqual(result.map((entry) => entry.files), [1, 2, 3, 4, 5]);
  assert.deepEqual(result.map((entry) => entry.items), [2, 3, 4, 5, 6]);
  assert.deepEqual(orderPacks(result).map((entry) => entry.name).sort(), [...names].sort());
});

// Fault: extra fields in a pack reply were passed straight through instead of keeping only the counts.
test("extra fields in a pack reply are dropped", async () => {
  const raw = {
    packs: [{ ...pack(), text: "private note text", nested: { kept: false } }],
    ignored: "drop me",
  };

  const result = await getPacks(reply(raw));

  assert.deepEqual(result, [pack()]);
  assert.equal("text" in (result[0] as Record<string, unknown>), false);
  assert.equal("nested" in (result[0] as Record<string, unknown>), false);
});

test("a packs 401 signs out once and throws the server words or the status fallback", async () => {
  const watcher = watchSignedOut();
  try {
    await assert.rejects(
      getPacks(reply({ error: "Please sign in again." }, 401)),
      { message: "Please sign in again." },
    );
    assert.equal(watcher.count(), 1);

    await assert.rejects(
      getPacks(reply({ error: "" }, 401)),
      { message: "You're signed out. Sign in again to continue." },
    );
    assert.equal(watcher.count(), 2);

    await assert.rejects(
      getPacks(rawReply("signed out", 401, "text/plain")),
      { message: "You're signed out. Sign in again to continue." },
    );
    assert.equal(watcher.count(), 3);
  } finally {
    watcher.stop();
  }
});

test("a failed packs request keeps the server words or names its status code", async () => {
  const watcher = watchSignedOut();
  const cases: Array<{ fetchFn: FetchLike; words: string }> = [
    { fetchFn: reply({ error: "Packs unavailable." }, 500), words: "Packs unavailable." },
    { fetchFn: reply({}, 503), words: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
    { fetchFn: reply({ error: "" }, 502), words: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
    { fetchFn: reply({ error: 42 }, 404), words: "That is not here any more. Go back and look again." },
    { fetchFn: reply(["bad"], 400), words: "Something went wrong in AGNTI. Try again in a moment." },
    { fetchFn: rawReply("gateway down", 502, "text/plain"), words: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
    { fetchFn: reply(null, 418), words: "Something went wrong in AGNTI. Try again in a moment." },
  ];
  try {
    for (const entry of cases) {
      await assert.rejects(getPacks(entry.fetchFn), { message: entry.words });
    }
    assert.equal(watcher.count(), 0);
  } finally {
    watcher.stop();
  }
});

test("a packs network failure rejects with the same error and signs nobody out", async () => {
  const watcher = watchSignedOut();
  const failure = new Error("Network is down.");
  const fetchFn: FetchLike = async () => {
    throw failure;
  };
  try {
    await assert.rejects(getPacks(fetchFn), (error: unknown) => {
      assert.equal(error, failure);
      return true;
    });
    assert.equal(watcher.count(), 0);
  } finally {
    watcher.stop();
  }
});

test("repeated pack calls send the same request and give the same answer", async () => {
  const payload = { packs: [pack(), pack({ name: "Second", files: 0, items: 0 })] };
  const { fetchFn, calls } = recorded(payload);

  const first = await getPacks(fetchFn);
  const second = await getPacks(fetchFn);

  assert.deepEqual(first, payload.packs);
  assert.deepEqual(second, payload.packs);
  assert.deepEqual(first, second);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
});

const INBOX_TASK = {
  name: "TA-20261225-001-check-the-plan.md",
  title: "Check the plan",
  writtenAt: "2026-12-25T09:00:00.000Z",
  held: false,
};

const TASK_BODY = {
  title: "Check the plan",
  goal: "Read the plan and list the open questions.",
  doneLooksLike: ["The open questions are listed."],
  mayTouch: ["apps/web/src/factory.tsx"],
  doneWhen: ["node --test apps/web/test/factory-model.test.ts"],
};

test("getFactoryTasks reads the inbox, an unset inbox and a missing route without an error", async () => {
  const list = recorded({ tasks: [{ ...INBOX_TASK, extra: "drop me" }] });
  assert.deepEqual(await getFactoryTasks(list.fetchFn), { kind: "ok", tasks: [INBOX_TASK] });
  assert.equal(list.calls.length, 1);
  assert.equal(list.calls[0].url, "/api/factory/tasks");
  assert.equal(list.calls[0].init.method, "GET");
  assert.equal(list.calls[0].init.credentials, "same-origin");

  assert.deepEqual(
    await getFactoryTasks(reply({ error: "The factory inbox is not set up." }, 409)),
    { kind: "unset" },
  );
  assert.deepEqual(await getFactoryTasks(reply({ error: "Not found" }, 404)), { kind: "unavailable" });
  await assert.rejects(getFactoryTasks(reply({ tasks: [{ ...INBOX_TASK, held: "no" }] })), {
    message: UNREADABLE,
  });
  await assert.rejects(getFactoryTasks(reply({ tasks: "none" })), { message: UNREADABLE });
});

test("sendFactoryTask posts the task with the app header and keeps the server refusal", async () => {
  const { fetchFn, calls } = recorded({ task: INBOX_TASK }, 201);
  assert.deepEqual(await sendFactoryTask(TASK_BODY, fetchFn), INBOX_TASK);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/factory/tasks");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.deepEqual(calls[0].init.headers, { "X-AGNTI": "1", "Content-Type": "application/json" });
  assert.equal(calls[0].init.body, JSON.stringify(TASK_BODY));

  await assert.rejects(
    sendFactoryTask(TASK_BODY, reply({ error: "A path may not touch a closed place." }, 400)),
    { message: "A path may not touch a closed place." },
  );
  await assert.rejects(sendFactoryTask(TASK_BODY, reply({ task: { ...INBOX_TASK, name: "" } }, 201)), {
    message: UNREADABLE,
  });
});

test("holdFactoryTask and releaseFactoryTask post to the encoded task name with an empty object", async () => {
  const held = { ...INBOX_TASK, held: true };
  const hold = recorded({ task: held });
  assert.deepEqual(await holdFactoryTask(INBOX_TASK.name, hold.fetchFn), held);
  assert.equal(hold.calls[0].url, `/api/factory/tasks/${INBOX_TASK.name}/hold`);
  assert.equal(hold.calls[0].init.method, "POST");
  assert.equal(hold.calls[0].init.body, "{}");
  assert.deepEqual(hold.calls[0].init.headers, { "X-AGNTI": "1", "Content-Type": "application/json" });

  const release = recorded({ task: INBOX_TASK });
  assert.deepEqual(await releaseFactoryTask(INBOX_TASK.name, release.fetchFn), INBOX_TASK);
  assert.equal(release.calls[0].url, `/api/factory/tasks/${INBOX_TASK.name}/release`);
  assert.equal(release.calls[0].init.body, "{}");

  await assert.rejects(
    holdFactoryTask(INBOX_TASK.name, reply({ error: "That task is already held." }, 409)),
    { message: "That task is already held." },
  );
});
