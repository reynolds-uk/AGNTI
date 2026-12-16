import { test } from "node:test";
import assert from "node:assert/strict";
import { chatStatusLine, fetchChatStatus } from "../src/chat-status.ts";

function fakeFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): typeof fetch {
  return handler as typeof fetch;
}

test("on with a model", async () => {
  let seenUrl: string | undefined;
  let seenInit: RequestInit | undefined;
  const status = await fetchChatStatus(
    fakeFetch(async (input, init) => {
      seenUrl = String(input);
      seenInit = init;
      return new Response(JSON.stringify({ on: true, model: "a model" }), { status: 200 });
    }),
  );
  assert.equal(seenUrl, "/api/chat");
  assert.equal(seenInit?.method, "GET");
  assert.equal(seenInit?.credentials, "same-origin");
  assert.deepEqual(status, { on: true, model: "a model" });
  assert.equal(chatStatusLine(status), null);
});

test("off with a reason", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () =>
      new Response(JSON.stringify({ on: false, reason: "Chat is switched off." }), { status: 200 }),
    ),
  );
  assert.deepEqual(status, { on: false, reason: "Chat is switched off." });
  assert.equal(chatStatusLine(status), "Chat is switched off.");
});

test("401 gives unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response("not allowed", { status: 401 })),
  );
  assert.deepEqual(status, {
    on: "unknown",
    reason: "Could not check whether chat is on.",
  });
  assert.equal(chatStatusLine(status), "Could not check whether chat is on.");
});

test("a network error gives unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => {
      throw new Error("network down");
    }),
  );
  assert.deepEqual(status, {
    on: "unknown",
    reason: "Could not check whether chat is on.",
  });
  assert.equal(chatStatusLine(status), "Could not check whether chat is on.");
});

test("a body of the wrong shape gives unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: "yes" }), { status: 200 })),
  );
  assert.deepEqual(status, {
    on: "unknown",
    reason: "Could not check whether chat is on.",
  });
  assert.equal(chatStatusLine(status), "Could not check whether chat is on.");
});
