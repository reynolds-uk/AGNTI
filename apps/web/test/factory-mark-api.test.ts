import test from "node:test";
import assert from "node:assert/strict";
import { putFactoryMark } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
const AT = "2031-03-04T05:06:07.000Z";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function reply(body: unknown, status = 200): FetchLike {
  return async () => jsonResponse(body, status);
}

test("putFactoryMark sends exactly the mark and note to the encoded save route", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ task: "T63-01-a b/c", mark: "set-aside", note: "hold", markedAt: AT });
  };
  const result = await putFactoryMark("T63-01-a b/c", "set-aside", "hold", fetchFn);
  assert.deepEqual(result, {
    kind: "kept",
    task: "T63-01-a b/c",
    mark: "set-aside",
    note: "hold",
    markedAt: AT,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/factory/changes/T63-01-a%20b%2Fc/mark");
  assert.equal(calls[0]?.init.method, "PUT");
  assert.equal(calls[0]?.init.credentials, "same-origin");
  const headers = new Headers(calls[0]?.init.headers);
  assert.equal(headers.get("X-AGNTI"), "1");
  assert.equal(headers.get("Content-Type"), "application/json");
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { mark: "set-aside", note: "hold" });
  assert.deepEqual(Object.keys(JSON.parse(String(calls[0]?.init.body))).sort(), ["mark", "note"]);
});

test("putFactoryMark keeps a cleared mark and a note-only mark", async () => {
  assert.deepEqual(
    await putFactoryMark("roof-survey", null, "", reply({ task: "roof-survey", mark: null, note: "", markedAt: null })),
    { kind: "kept", task: "roof-survey", mark: null, note: "", markedAt: null },
  );
  assert.deepEqual(
    await putFactoryMark("roof-survey", null, "only a note", reply({ task: "roof-survey", mark: null, note: "only a note", markedAt: AT })),
    { kind: "kept", task: "roof-survey", mark: null, note: "only a note", markedAt: AT },
  );
});

test("putFactoryMark gives not set up, not found, offline and failed states", async () => {
  assert.deepEqual(
    await putFactoryMark("roof-survey", "looks-right", "", reply({ error: "Keeping marks is not set up." }, 409)),
    { kind: "not-set-up" },
  );
  assert.deepEqual(
    await putFactoryMark("roof-survey", "looks-right", "", reply({ error: "no such change" }, 404)),
    { kind: "not-found" },
  );
  const down: FetchLike = async () => {
    throw new TypeError("Failed to fetch");
  };
  assert.deepEqual(await putFactoryMark("roof-survey", "looks-right", "", down), { kind: "offline" });
  assert.deepEqual(
    await putFactoryMark("roof-survey", "looks-right", "", reply({ error: "The mark could not be kept." }, 500)),
    { kind: "failed", reason: "The mark could not be kept." },
  );
  assert.deepEqual(
    await putFactoryMark("roof-survey", "looks-right", "", reply({}, 503)),
    { kind: "failed", reason: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." },
  );
});

test("putFactoryMark refuses a malformed answer as failed, never a throw", async () => {
  const base = { task: "roof-survey", mark: "looks-right", note: "", markedAt: AT };
  const bad: unknown[] = [
    null,
    [],
    "reply",
    { ...base, task: "" },
    { ...base, task: 7 },
    { ...base, mark: "approved" },
    { ...base, mark: 7 },
    { ...base, mark: undefined },
    { ...base, note: 7 },
    { ...base, note: "x".repeat(501) },
    { ...base, markedAt: 7 },
    { ...base, markedAt: "yesterday" },
    { task: "roof-survey", mark: "looks-right", note: "" },
  ];
  for (const value of bad) {
    assert.deepEqual(
      await putFactoryMark("roof-survey", "looks-right", "", reply(value)),
      { kind: "failed", reason: UNREADABLE },
      JSON.stringify(value).slice(0, 100),
    );
  }
  const notJson: FetchLike = async () => new Response("plain words", { status: 200 });
  assert.deepEqual(
    await putFactoryMark("roof-survey", "looks-right", "", notJson),
    { kind: "failed", reason: UNREADABLE },
  );
});

test("putFactoryMark on 401 signs out and throws the server words", async () => {
  let count = 0;
  const stop = onSignedOut(() => { count += 1; });
  try {
    await assert.rejects(
      putFactoryMark("roof-survey", "looks-right", "", reply({ error: "Please sign in again." }, 401)),
      { message: "Please sign in again." },
    );
    assert.equal(count, 1);
  } finally {
    stop();
  }
});
