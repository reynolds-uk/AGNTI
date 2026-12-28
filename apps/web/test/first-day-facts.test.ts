import test from "node:test";
import assert from "node:assert/strict";
import { getFirstDay } from "../src/first-day-api.ts";
import type { FetchLike } from "../src/first-day-api.ts";
import { deviceAskedQuestion, firstDayFactsFromReply } from "../src/first-day-model.ts";
import { createChatStore } from "../src/chat-store.ts";
import { onSignedOut } from "../src/signed-out.ts";

type Call = { url: string; init: RequestInit };

function replyFetch(status: number, body?: unknown): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (body === undefined) return new Response(null, { status });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchFn, calls };
}

function memoryStore(seed: string | null = null) {
  const items = new Map<string, string>();
  if (seed !== null) items.set("agnti.chat.v1", seed);
  return {
    getItem(key: string) {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      items.set(key, value);
    },
  };
}

test("each first-day reply fact is read with its own boolean and nothing else", () => {
  assert.deepEqual(
    firstDayFactsFromReply({ hasAddedNotes: true, hasPasskey: false }),
    { hasAddedNotes: true, hasPasskey: false },
  );
  assert.deepEqual(
    firstDayFactsFromReply({ hasAddedNotes: false, hasPasskey: true }),
    { hasAddedNotes: false, hasPasskey: true },
  );
  assert.deepEqual(
    firstDayFactsFromReply({ hasAddedNotes: true, hasPasskey: true, extra: "ignored" }),
    { hasAddedNotes: true, hasPasskey: true },
  );
});

test("a wrong-shaped first-day reply gives null and never throws", () => {
  const shapes: unknown[] = [
    null,
    undefined,
    [],
    [true, false],
    "facts",
    0,
    Number.NaN,
    true,
    false,
    () => true,
    Symbol("facts"),
    0n,
    {},
    { hasAddedNotes: true },
    { hasPasskey: false },
    { hasAddedNotes: "true", hasPasskey: false },
    { hasAddedNotes: true, hasPasskey: "false" },
    { hasAddedNotes: 1, hasPasskey: 0 },
    { hasAddedNotes: null, hasPasskey: null },
    { hasAddedNotes: [], hasPasskey: {} },
  ];
  for (const shape of shapes) {
    assert.equal(firstDayFactsFromReply(shape), null, String(shape));
  }
  const hostile = {};
  Object.defineProperty(hostile, "hasAddedNotes", {
    get() { throw new Error("boom"); },
  });
  assert.equal(firstDayFactsFromReply(hostile), null);
});

test("getFirstDay GETs /api/first-day and returns both facts", async () => {
  const { fetchFn, calls } = replyFetch(200, { hasAddedNotes: true, hasPasskey: false });
  assert.deepEqual(await getFirstDay(fetchFn), { hasAddedNotes: true, hasPasskey: false });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/first-day");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.headers, undefined);
});

test("a missing, failed or malformed first-day reply gives null with no error", async () => {
  for (const [status, body] of [
    [404, { error: "Not found" }],
    [500, { error: "Boom." }],
    [200, {}],
    [200, { hasAddedNotes: "true", hasPasskey: true }],
    [200, []],
    [200, null],
  ] as const) {
    const { fetchFn } = replyFetch(status, body);
    assert.equal(await getFirstDay(fetchFn), null, `${status} ${JSON.stringify(body)}`);
  }
  const noBody = replyFetch(200);
  assert.equal(await getFirstDay(noBody.fetchFn), null);
  const badJson: FetchLike = async () => new Response("<html>no</html>", { status: 200 });
  assert.equal(await getFirstDay(badJson), null);
  const failed: FetchLike = async () => { throw new TypeError("Failed to fetch"); };
  assert.equal(await getFirstDay(failed), null);
  const pending: FetchLike = () => new Promise<Response>(() => {});
  assert.equal(await Promise.race([
    getFirstDay(pending).then(() => "settled", () => "settled"),
    Promise.resolve("pending"),
  ]), "pending");
});

test("a 401 first-day reply signs out and returns null without throwing", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => { signedOutCalls += 1; });
  try {
    const { fetchFn } = replyFetch(401, { error: "Sign in first." });
    assert.equal(await getFirstDay(fetchFn), null);
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
});

test("the device has asked a question when its kept conversation holds one", () => {
  assert.equal(deviceAskedQuestion({ said: [] }), false);
  assert.equal(deviceAskedQuestion({ said: [{ key: 1, text: "Keep this.", kind: "note", state: "kept" }] }), false);
  assert.equal(deviceAskedQuestion({
    said: [
      { key: 1, text: "Keep this.", kind: "note", state: "kept" },
      { key: 2, text: "Where are we growing?", kind: "note", state: "kept", asked: true },
    ],
  }), true);
  assert.equal(deviceAskedQuestion({
    said: [{ key: 1, text: "Where are we growing?", kind: "note", state: "failed", asked: true }],
  }), false);
  assert.equal(deviceAskedQuestion({
    said: [{ key: 1, text: "Where are we growing?", kind: "note", state: "undone", asked: true }],
  }), false);
});

test("wrong-shaped device conversations leave the question step open and never throw", () => {
  for (const shape of [
    null,
    undefined,
    "conversation",
    42,
    true,
    [],
    {},
    { said: null },
    { said: "none" },
    { said: [null, "x", 2, [], {}] },
  ]) {
    assert.equal(deviceAskedQuestion(shape), false, String(shape));
  }
  const hostile = {};
  Object.defineProperty(hostile, "said", {
    get() { throw new Error("boom"); },
  });
  assert.equal(deviceAskedQuestion(hostile), false);
});

test("the chat store keeps a question across loads and clears it for a new conversation", () => {
  const turn = { key: 1, text: "Where are we growing?", kind: "note", state: "kept", asked: true };
  const saved = JSON.stringify({ said: [turn], conversationId: "conv-1", offWords: null });
  const store = createChatStore(memoryStore(saved));
  assert.equal(deviceAskedQuestion(store.get()), true);

  store.newConversation();
  assert.equal(deviceAskedQuestion(store.get()), false);

  const notesOnly = createChatStore(memoryStore(JSON.stringify({
    said: [{ key: 1, text: "Keep this.", kind: "note", state: "kept" }],
    conversationId: "conv-2",
    offWords: null,
  })));
  assert.equal(deviceAskedQuestion(notesOnly.get()), false);

  const broken = createChatStore(memoryStore("not json"));
  assert.equal(deviceAskedQuestion(broken.get()), false);
});

test("the first-day facts compose each fact without undoing one already known", async () => {
  const firstDay = await import("../src/first-day-model.ts");
  assert.deepEqual(
    firstDay.firstDayRows({ hasAddedNotes: true }).map((row) => row.done),
    [true, false, false, false],
  );
  assert.deepEqual(
    firstDay.firstDayRows({ hasAddedNotes: false }).map((row) => row.done),
    [false, false, false, false],
  );
  assert.deepEqual(
    firstDay.firstDayRows({ hasPasskey: true }).map((row) => row.done),
    [false, false, false, true],
  );
  assert.deepEqual(
    firstDay.firstDayRows({ hasPasskey: false }).map((row) => row.done),
    [false, false, false, false],
  );
  assert.deepEqual(
    firstDay.firstDayRows({ hasAsked: true }).map((row) => row.done),
    [false, false, true, false],
  );
  assert.deepEqual(
    firstDay.firstDayRows({ hasAsked: false }).map((row) => row.done),
    [false, false, false, false],
  );
});
