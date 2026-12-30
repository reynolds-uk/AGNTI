import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

import { sendFeedback } from "../src/feedback-api.ts";

function okResponse(): Response {
  return new Response(JSON.stringify({ id: "fb-1" }), {
    status: 201,
    headers: { "Content-Type": "application/json" },
  });
}

function recordingFetch(
  calls: Array<{ url: string; init: RequestInit }>,
): (url: string, init: RequestInit) => Promise<Response> {
  return async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return okResponse();
  };
}

function sentBody(init: RequestInit): Record<string, unknown> {
  assert.equal(typeof init.body, "string");
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

test("allows about at exactly 120 characters and sends it unchanged", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const about = "a".repeat(120);

  await sendFeedback({ kind: "answer", about }, recordingFetch(calls));

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error("expected a call");
  assert.equal(sentBody(call.init).about, about);
});

test("rejects about at 121 characters and does not call fetch", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];

  await assert.rejects(
    sendFeedback(
      { kind: "answer", about: "a".repeat(121) },
      recordingFetch(calls),
    ),
    { message: "Keep the about under 120 characters." },
  );
  assert.equal(calls.length, 0);
});

test("allows note at exactly 500 characters and sends it unchanged", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const note = "n".repeat(500);

  await sendFeedback({ kind: "job", note }, recordingFetch(calls));

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error("expected a call");
  assert.equal(sentBody(call.init).note, note);
});

test("rejects note at 501 characters and does not call fetch", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];

  await assert.rejects(
    sendFeedback({ kind: "screen", note: "n".repeat(501) }, recordingFetch(calls)),
    { message: "Keep the note under 500 characters." },
  );
  assert.equal(calls.length, 0);
});

test("allows empty strings for about and note and sends them unchanged", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const body = { kind: "screen" as const, about: "", note: "" };

  await sendFeedback(body, recordingFetch(calls));

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error("expected a call");
  assert.deepEqual(sentBody(call.init), body);
});

test("omits absent about and note from the JSON body", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];

  await sendFeedback({ kind: "job" }, recordingFetch(calls));

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error("expected a call");
  assert.deepEqual(sentBody(call.init), { kind: "job" });
});

test("preserves spaces, quotes, emoji and non-English letters in the JSON body", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const body = {
    kind: "answer" as const,
    about: `A "quoted" answer with spaces`,
    note: `Café, naïve, 日本語, emoji 🚀 and 'single quotes'`,
  };

  await sendFeedback(body, recordingFetch(calls));

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error("expected a call");
  assert.deepEqual(sentBody(call.init), body);
});

test("rejects a very long about string before calling fetch", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];

  await assert.rejects(
    sendFeedback(
      { kind: "answer", about: "a".repeat(10000) },
      recordingFetch(calls),
    ),
    { message: "Keep the about under 120 characters." },
  );
  assert.equal(calls.length, 0);
});

test("checks about before note when both are over their limits", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];

  await assert.rejects(
    sendFeedback(
      { kind: "screen", about: "a".repeat(121), note: "n".repeat(501) },
      recordingFetch(calls),
    ),
    { message: "Keep the about under 120 characters." },
  );
  assert.equal(calls.length, 0);
});

test("sends the same request body on two identical calls", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const body = { kind: "answer" as const, about: "answer-12", note: "Still wrong." };
  const fetchFn = recordingFetch(calls);

  await sendFeedback(body, fetchFn);
  await sendFeedback(body, fetchFn);

  assert.equal(calls.length, 2);
  assert.deepEqual(
    calls.map((call) => sentBody(call.init)),
    [body, body],
  );
});

// Fault: a note for a project and "This was wrong" showed the server's own short words, "something went wrong", and no way on.
test("a refusal is said with a way on, for what was wrong and for a note in a project", async () => {
  const refuse = async () => new Response(JSON.stringify({ error: "something went wrong" }), { status: 500 });
  await assert.rejects(sendFeedback({ kind: "screen", note: "x" }, refuse), { message: "Something went wrong in AGNTI. Try again in a moment." });
  assert.match(readFileSync(new URL("../src/capture.tsx", import.meta.url), "utf8"), /reason\.trim\(\) !== ""\) return plainReason\(reason\);/);
});
