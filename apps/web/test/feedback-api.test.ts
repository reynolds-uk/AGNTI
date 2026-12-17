import assert from "node:assert/strict";
import test from "node:test";

import { sendFeedback } from "../src/feedback-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("sends a POST with the AGNTI header, JSON type and same-origin credentials", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return jsonResponse({ id: "fb-1" }, 201);
  };

  const body = { kind: "answer" as const, about: "answer-12", note: "It was wrong." };
  await sendFeedback(body, fetchFn);

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error("expected a call");
  assert.equal(call.url, "/api/feedback");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.credentials, "same-origin");

  const headers = call.init.headers as Record<string, string>;
  assert.equal(headers["X-AGNTI"], "1");
  assert.equal(headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(call.init.body as string), body);
});

test("refuses a long note before sending", async () => {
  let sent = false;
  const fetchFn = async (): Promise<Response> => {
    sent = true;
    return jsonResponse({ id: "fb-1" }, 201);
  };

  await assert.rejects(
    sendFeedback({ kind: "screen", note: "x".repeat(501) }, fetchFn),
    { message: "Keep the note under 500 characters." },
  );
  assert.equal(sent, false);
});

test("a 401 reply calls signedOut and throws", async () => {
  let told = false;
  const unsubscribe = onSignedOut(() => {
    told = true;
  });

  try {
    const fetchFn = async (): Promise<Response> => new Response(null, { status: 401 });
    await assert.rejects(sendFeedback({ kind: "job", about: "job-9" }, fetchFn));
    assert.equal(told, true);
  } finally {
    unsubscribe();
  }
});

test("a 400 throws the server's words", async () => {
  const fetchFn = async (): Promise<Response> =>
    jsonResponse({ error: "That answer was already sent." }, 400);

  await assert.rejects(sendFeedback({ kind: "answer", about: "answer-3" }, fetchFn), {
    message: "That answer was already sent.",
  });
});
