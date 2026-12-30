import test from "node:test";
import assert from "node:assert/strict";
import {
  factoryQuery,
  getFactories,
  getFactory,
  getFactoryChange,
  getFactoryMarks,
  getFactoryTasks,
  holdFactoryTask,
  putFactoryMark,
  releaseFactoryTask,
  sendFactoryTask,
} from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";

type Call = { url: string; init: RequestInit };

function recording(): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    throw new TypeError("no network in this test");
  };
  return { fetchFn, calls };
}

async function settle(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // only the request address matters here
  }
}

const LIST = {
  factories: [
    { name: "alpha", on: true, loop: "running", updatedAt: "2026-12-26T21:00:00Z", running: 2, waiting: 1, needsYou: 0 },
    { name: "beta", on: false },
  ],
  more: 0,
  problem: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("getFactories reads the list route and keeps only the expected fields", async () => {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      ...LIST,
      extra: "drop me",
      factories: LIST.factories.map((entry) => ({ ...entry, extra: "drop me" })),
    });
  };
  const result = await getFactories(fetchFn);
  assert.deepEqual(result, LIST);
  assert.equal(JSON.stringify(result).includes("drop me"), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/factories");
  assert.equal(calls[0]?.init.method, "GET");
  assert.equal(calls[0]?.init.credentials, "same-origin");
  assert.equal(calls[0]?.init.body, undefined);
  assert.equal(calls[0]?.init.headers, undefined);
});

test("getFactories refuses a reply that is not the expected shape", async () => {
  const bad: unknown[] = [
    null,
    [],
    {},
    { factories: [], more: 0 },
    { factories: [], more: 0, problem: null, extra: true, wrong: 1 },
  ];
  for (const body of bad.slice(0, 4)) {
    await assert.rejects(
      getFactories(async () => jsonResponse(body)),
      { message: "The answer from AGNTI could not be read. Try again." },
      JSON.stringify(body),
    );
  }
  await assert.rejects(
    getFactories(async () => jsonResponse({ factories: "none", more: 0, problem: null })),
    { message: "The answer from AGNTI could not be read. Try again." },
  );
});

test("every factory request sends a valid factory name as ?factory=<name>", async () => {
  const name = "desk-two";
  const query = `?factory=${name}`;

  const basic = recording();
  await settle(getFactory(basic.fetchFn, name));
  await settle(getFactoryTasks(basic.fetchFn, name));
  await settle(sendFactoryTask({ title: "One" } as never, basic.fetchFn, name));
  await settle(holdFactoryTask("TA-1.md", basic.fetchFn, name));
  await settle(releaseFactoryTask("TA-1.md", basic.fetchFn, name));
  await settle(getFactoryChange("TA-1", basic.fetchFn, name));
  await settle(getFactoryMarks(basic.fetchFn, name));
  await settle(putFactoryMark("TA-1", "looks-right", "", basic.fetchFn, name));

  assert.deepEqual(basic.calls.map((call) => call.url), [
    `/api/factory${query}`,
    `/api/factory/tasks${query}`,
    `/api/factory/tasks${query}`,
    `/api/factory/tasks/TA-1.md/hold${query}`,
    `/api/factory/tasks/TA-1.md/release${query}`,
    `/api/factory/changes/TA-1${query}`,
    `/api/factory/changes${query}`,
    `/api/factory/changes/TA-1/mark${query}`,
  ]);
});

test("with no factory name every request address is unchanged", async () => {
  const basic = recording();
  await settle(getFactory(basic.fetchFn));
  await settle(getFactoryTasks(basic.fetchFn));
  await settle(sendFactoryTask({ title: "One" } as never, basic.fetchFn));
  await settle(holdFactoryTask("TA-1.md", basic.fetchFn));
  await settle(releaseFactoryTask("TA-1.md", basic.fetchFn));
  await settle(getFactoryChange("TA-1", basic.fetchFn));
  await settle(getFactoryMarks(basic.fetchFn));
  await settle(putFactoryMark("TA-1", "looks-right", "", basic.fetchFn));

  assert.deepEqual(basic.calls.map((call) => call.url), [
    "/api/factory",
    "/api/factory/tasks",
    "/api/factory/tasks",
    "/api/factory/tasks/TA-1.md/hold",
    "/api/factory/tasks/TA-1.md/release",
    "/api/factory/changes/TA-1",
    "/api/factory/changes",
    "/api/factory/changes/TA-1/mark",
  ]);
});

test("a name that does not fit the rule is treated as no name", async () => {
  const badNames: unknown[] = [
    "",
    " ",
    "-a",
    "Desk",
    "desk_two",
    "desk.two",
    "desk/two",
    "desk two",
    "é",
    "..",
    "a".repeat(42),
    "alpha?factory=beta",
    "alpha&x=1",
    "alpha\n",
    null,
    undefined,
    7,
    {},
  ];
  for (const name of badNames) {
    const { fetchFn, calls } = recording();
    await settle(getFactory(fetchFn, name as never));
    assert.equal(calls[0]?.url, "/api/factory", JSON.stringify(name));
  }

  for (const good of ["a", "0", "desk-two", "cloud-runner-3", "a".repeat(41)]) {
    assert.equal(factoryQuery(good), `?factory=${encodeURIComponent(good)}`, good);
  }
  const longest = "a".repeat(41);
  const { fetchFn, calls } = recording();
  await settle(getFactoryMarks(fetchFn, longest));
  assert.equal(calls[0]?.url, `/api/factory/changes?factory=${longest}`);
});

test("a factory name is always encoded in the query", async () => {
  const original = encodeURIComponent;
  let encoded = 0;
  encodeURIComponent = ((value: string) => {
    encoded += 1;
    return original(value);
  }) as typeof encodeURIComponent;
  try {
    assert.equal(factoryQuery("desk-two"), "?factory=desk-two");
    assert.equal(encoded, 1);
  } finally {
    encodeURIComponent = original;
  }
});
