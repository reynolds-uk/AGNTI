import { test } from "node:test";
import assert from "node:assert/strict";
import { chatStatusLine, fetchChatStatus } from "../src/chat-status.ts";
import type { ChatStatus } from "../src/chat-status.ts";

function fakeFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): typeof fetch {
  return handler as typeof fetch;
}

const UNKNOWN_REASON = "Could not check whether chat is on.";

test("empty string model is kept as an empty model", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: true, model: "" }), { status: 200 })),
  );
  assert.deepEqual(status, { on: true, model: "" });
});

test("empty list body is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify([]), { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("missing model field is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: true }), { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("missing reason field is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: false }), { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("null json body is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response("null", { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("a number where model text is expected is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: true, model: 7 }), { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("a string on value is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: "true", model: "a model" }), { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("an array where an object is expected is treated as unknown", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify(["on", true]), { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("model text with spaces, quotes, emoji and non-English letters is kept", async () => {
  const model = "  café \"quoted\" 😀 模型  ";
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: true, model }), { status: 200 })),
  );
  assert.deepEqual(status, { on: true, model });
});

test("very long model text is kept in full", async () => {
  const model = "m".repeat(100_000);
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: true, model }), { status: 200 })),
  );
  assert.deepEqual(status, { on: true, model });
});

test("extra fields from the server are dropped", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () =>
      new Response(JSON.stringify({ on: true, model: "a model", extra: 1 }), { status: 200 }),
    ),
  );
  assert.deepEqual(status, { on: true, model: "a model" });
});

test("a non-200 status gives the unknown reason", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response(JSON.stringify({ on: true, model: "a model" }), { status: 500 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("a rejected fetch gives the unknown reason", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => {
      throw new Error("network down");
    }),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("invalid json gives the unknown reason", async () => {
  const status = await fetchChatStatus(
    fakeFetch(async () => new Response("not json", { status: 200 })),
  );
  assert.deepEqual(status, { on: "unknown", reason: UNKNOWN_REASON });
});

test("default fetch uses the global fetch and the stand-in is restored", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch(async () =>
    new Response(JSON.stringify({ on: false, reason: "Chat is switched off." }), { status: 200 }),
  );
  try {
    const status = await fetchChatStatus();
    assert.deepEqual(status, { on: false, reason: "Chat is switched off." });
  } finally {
    globalThis.fetch = real;
  }
});

test("the same call twice gives the same answer", async () => {
  const fake = fakeFetch(async () =>
    new Response(JSON.stringify({ on: true, model: "a model" }), { status: 200 }),
  );
  const first = await fetchChatStatus(fake);
  const second = await fetchChatStatus(fake);
  assert.deepEqual(first, second);
});

test("chatStatusLine returns an empty reason as an empty string", () => {
  const status: ChatStatus = { on: false, reason: "" };
  assert.equal(chatStatusLine(status), "");
});

test("chatStatusLine returns the unknown reason text", () => {
  const status: ChatStatus = { on: "unknown", reason: UNKNOWN_REASON };
  assert.equal(chatStatusLine(status), UNKNOWN_REASON);
});
