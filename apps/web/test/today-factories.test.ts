// Today's factory card with more than one factory: the list once, names in need, and the gallery states.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getTodayFactory } from "../src/today-api.ts";
import type { FetchLike } from "../src/today-api.ts";
import { todayFactoriesRow, todayFactoryRow } from "../src/today-factory-model.ts";
import { states, namedFactoryState } from "../src/gallery/today-data.ts";

type Call = { url: string; init: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fakeFetch(replies: Record<string, unknown>): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (Object.hasOwn(replies, url)) return jsonResponse(replies[url]);
    return jsonResponse({ error: "Not found" }, 404);
  };
  return { fetchFn, calls };
}

const UPDATED = "2026-12-26T07:58:00.000Z";

function listReply(factories: unknown[]): unknown {
  return { factories, more: 0, problem: null };
}

function statusEntry(name: string, needsYou = 0): unknown {
  return {
    name,
    on: true,
    loop: "running",
    updatedAt: UPDATED,
    running: 0,
    waiting: 0,
    needsYou,
  };
}

test("with two factories Today reads the list once and names the one in need", async () => {
  const list = listReply([
    statusEntry("cloud-runner", 0),
    statusEntry("desk-two", 1),
  ]);
  const { fetchFn, calls } = fakeFetch({ "/api/factories": list });
  const loaded = await getTodayFactory(fetchFn);
  assert.equal(loaded.kind, "many");
  assert.deepEqual(calls.map((call) => call.url), ["/api/factories"]);
  const row = todayFactoryRow(loaded.kind === "many" ? loaded.reply : null);
  assert.ok(row);
  assert.equal(row.title, "desk-two needs you");
  assert.equal(row.detail, "1 task failed");
  assert.equal(row.factory, "desk-two");
});

test("with one factory the single status request is still made and the card is unchanged", async () => {
  const single = {
    on: true,
    status: {
      updatedAt: UPDATED,
      loop: "running",
      today: { passed: 1, failed: 0 },
      tasks: [],
      needsYou: [{ task: "T68-01", reason: "failed-every-try", at: UPDATED }],
    },
  };
  const { fetchFn, calls } = fakeFetch({
    "/api/factories": listReply([statusEntry("factory", 1)]),
    "/api/factory": single,
  });
  const loaded = await getTodayFactory(fetchFn);
  assert.equal(loaded.kind, "one");
  assert.equal(calls.some((call) => call.url === "/api/factory"), true);
  const row = todayFactoryRow(loaded.kind === "one" ? loaded.reply : null);
  assert.ok(row);
  assert.equal(row.title, "1 task needs you");
  assert.equal(row.factory, undefined);
});

test("when the list route is absent Today still reads the single factory as it did before", async () => {
  const single = {
    on: true,
    status: {
      updatedAt: UPDATED,
      loop: "running",
      today: { passed: 1, failed: 0 },
      tasks: [],
      idleSince: "11:00",
    },
  };
  const { fetchFn } = fakeFetch({ "/api/factory": single });
  const loaded = await getTodayFactory(fetchFn);
  assert.equal(loaded.kind, "one");
  const row = todayFactoryRow(loaded.kind === "one" ? loaded.reply : null);
  assert.ok(row);
  assert.equal(row.title, "The factory has run out of work");
  assert.equal(row.detail, "Since 11:00");
});

test("a list reply of the wrong shape leaves no card and no error", async () => {
  const { fetchFn, calls } = fakeFetch({ "/api/factories": { factories: "none" } });
  const loaded = await getTodayFactory(fetchFn);
  assert.deepEqual(loaded, { kind: "none" });
  assert.deepEqual(calls.map((call) => call.url), ["/api/factories"]);
  assert.equal(todayFactoryRow(null), null);
});

test("a factory whose status cannot be read counts as needing a look with the server words", async () => {
  const list = listReply([
    statusEntry("cloud-runner", 0),
    { name: "desk-two", on: true, problem: "The status file is not valid JSON." },
  ]);
  const { fetchFn } = fakeFetch({ "/api/factories": list });
  const loaded = await getTodayFactory(fetchFn);
  assert.equal(loaded.kind, "many");
  const row = todayFactoryRow(loaded.kind === "many" ? loaded.reply : null);
  assert.ok(row);
  assert.equal(row.title, "desk-two needs a look");
  assert.equal(row.detail, "The status file is not valid JSON.");
  assert.equal(row.factory, "desk-two");
});

test("two factories in need say how many and name the first", () => {
  const row = todayFactoriesRow(listReply([
    statusEntry("cloud-runner", 2),
    statusEntry("desk-two", 1),
  ]));
  assert.ok(row);
  assert.equal(row.title, "2 factories need a look");
  assert.equal(row.detail, "cloud-runner needs you: 2 tasks failed");
  assert.equal(row.factory, "cloud-runner");
});

test("the gallery keeps the single factory card state and adds one named factory state", () => {
  const old = states.find((state) => state.state === "The factory needs you");
  assert.ok(old);
  assert.ok(old.replies["GET /api/factory"]);

  assert.equal(namedFactoryState.surface, "Today");
  assert.equal(namedFactoryState.state, "Two factories, desk-two needs you");
  assert.match(namedFactoryState.note ?? "", /^[A-Z].*\.$/);
  const list = namedFactoryState.replies["GET /api/factories"];
  assert.ok(list && "status" in list);
  if (!list || !("status" in list)) throw new Error("expected the gallery list reply");
  assert.equal(list.status, 200);
  const row = todayFactoriesRow(list.body);
  assert.ok(row);
  assert.equal(row.title, "desk-two needs you");
  assert.equal(row.detail, "1 task failed");
  assert.equal(row.factory, "desk-two");

  const brief = namedFactoryState.replies["GET /api/brief"];
  if (!brief || !("status" in brief)) throw new Error("expected the gallery brief reply");
  assert.equal(brief.status, 200);
  assert.equal((brief.body as { headline: string }).headline, "Two things need you today.");
  const today = namedFactoryState.replies["GET /api/today"];
  if (!today || !("status" in today)) throw new Error("expected the gallery today reply");
  assert.equal(today.status, 200);
  const commitments = (today.body as { commitments: unknown[] }).commitments;
  assert.equal(commitments.length, 1);
  assert.equal(commitments.length + (row ? 1 : 0), 2, "the brief's headline counts the promise and the factory");

  const entriesPath = fileURLToPath(new URL("../src/gallery/today-entries.tsx", import.meta.url));
  const source = readFileSync(entriesPath, "utf8");
  assert.match(source, /namedFactoryState/);
  assert.match(source, /\[\.\.\.states, namedFactoryState\]/);
});
