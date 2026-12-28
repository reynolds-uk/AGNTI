import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_REQUESTS_NONE,
  SYSTEM_REQUESTS_TITLE,
  parseSystemRequests,
  systemRequestsView,
} from "../src/system-requests-model.ts";
import { getSystemRequests } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const SINCE = "2026-12-24T08:00:00.000Z";

function reply(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    lastHour: 214,
    errorsLastHour: 0,
    slowestMs: 420,
    since: SINCE,
    ...overrides,
  };
}

test("the requests title and empty line are plainly worded", () => {
  assert.equal(SYSTEM_REQUESTS_TITLE, "Requests");
  assert.equal(SYSTEM_REQUESTS_NONE, "No requests in the last hour.");
});

test("parseSystemRequests keeps a clean copy of a well-formed reply", () => {
  assert.deepEqual(parseSystemRequests(reply()), {
    lastHour: 214,
    errorsLastHour: 0,
    slowestMs: 420,
    since: SINCE,
  });
  assert.deepEqual(parseSystemRequests(reply({ slowestMs: null, extra: "ignored" })), {
    lastHour: 214,
    errorsLastHour: 0,
    slowestMs: null,
    since: SINCE,
  });
  assert.deepEqual(parseSystemRequests(reply({ lastHour: 0, errorsLastHour: 0 })), {
    lastHour: 0,
    errorsLastHour: 0,
    slowestMs: 420,
    since: SINCE,
  });
});

test("parseSystemRequests refuses malformed replies and never throws", () => {
  for (const bad of [
    null,
    undefined,
    42,
    "text",
    [],
    {},
    reply({ lastHour: -1 }),
    reply({ lastHour: 1.5 }),
    reply({ lastHour: Number.NaN }),
    reply({ lastHour: Number.POSITIVE_INFINITY }),
    reply({ lastHour: "214" }),
    reply({ errorsLastHour: -1 }),
    reply({ errorsLastHour: 1.5 }),
    reply({ errorsLastHour: Number.NaN }),
    reply({ errorsLastHour: "0" }),
    reply({ lastHour: 2, errorsLastHour: 3 }),
    reply({ slowestMs: "420" }),
    reply({ slowestMs: -1 }),
    reply({ slowestMs: Number.NaN }),
    reply({ slowestMs: Number.POSITIVE_INFINITY }),
    reply({ slowestMs: undefined }),
    reply({ since: 42 }),
    reply({ since: null }),
    reply({ since: "" }),
    reply({ since: "   " }),
    reply({ since: "not a time" }),
    Object.defineProperty({}, "lastHour", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    }),
  ]) {
    assert.equal(parseSystemRequests(bad), null, String(bad));
  }
  for (const key of ["lastHour", "errorsLastHour", "slowestMs", "since"]) {
    const missing = reply();
    delete missing[key];
    assert.equal(parseSystemRequests(missing), null, key);
  }
});

test("the line says counts with thousands separators, failed or none, in the right tone", () => {
  assert.deepEqual(systemRequestsView(reply({ lastHour: 0, errorsLastHour: 0 })), {
    line: "No requests in the last hour.",
    tone: "quiet",
    slowest: null,
  });
  assert.deepEqual(
    systemRequestsView(reply({ lastHour: 0, errorsLastHour: 0, slowestMs: null })),
    { line: "No requests in the last hour.", tone: "quiet", slowest: null },
  );
  assert.deepEqual(systemRequestsView(reply({ lastHour: 1, errorsLastHour: 0, slowestMs: null })), {
    line: "1 request in the last hour, none failed.",
    tone: "good",
    slowest: null,
  });
  assert.deepEqual(systemRequestsView(reply({ lastHour: 214, errorsLastHour: 0, slowestMs: 420 })), {
    line: "214 requests in the last hour, none failed.",
    tone: "good",
    slowest: "Slowest: 420 ms",
  });
  assert.deepEqual(systemRequestsView(reply({ lastHour: 214, errorsLastHour: 3, slowestMs: 0 })), {
    line: "214 requests in the last hour, 3 failed.",
    tone: "attention",
    slowest: "Slowest: 0 ms",
  });
  assert.deepEqual(systemRequestsView(reply({ lastHour: 1, errorsLastHour: 1, slowestMs: 12.5 })), {
    line: "1 request in the last hour, 1 failed.",
    tone: "attention",
    slowest: "Slowest: 12.5 ms",
  });
  assert.deepEqual(systemRequestsView(reply({ lastHour: 1200, errorsLastHour: 0, slowestMs: 1200 })), {
    line: "1,200 requests in the last hour, none failed.",
    tone: "good",
    slowest: "Slowest: 1,200 ms",
  });
  assert.deepEqual(systemRequestsView(reply({ lastHour: 1200, errorsLastHour: 25, slowestMs: null })), {
    line: "1,200 requests in the last hour, 25 failed.",
    tone: "attention",
    slowest: null,
  });
  assert.equal(systemRequestsView(null), null);
  assert.equal(systemRequestsView(reply({ lastHour: "many" })), null);
});

function standIn(status: number, body: unknown): { fetchFn: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push(`${init.method} ${url} ${String(init.credentials)}`);
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status, headers: { "Content-Type": "application/json" } });
  };
  return { fetchFn, calls };
}

test("getSystemRequests reads the route and accepts a well-formed reply", async () => {
  const { fetchFn, calls } = standIn(200, reply());
  assert.deepEqual(await getSystemRequests(fetchFn), reply());
  assert.deepEqual(calls, ["GET /api/system/requests same-origin"]);
});

test("getSystemRequests gives null for a missing route, a bad reply or a failed read", async () => {
  assert.equal(await getSystemRequests(standIn(404, { error: "not found" }).fetchFn), null);
  assert.equal(await getSystemRequests(standIn(500, { error: "failed" }).fetchFn), null);
  assert.equal(await getSystemRequests(standIn(200, reply({ lastHour: "x" })).fetchFn), null);
  assert.equal(await getSystemRequests(standIn(200, "not json").fetchFn), null);
  const failing: FetchLike = async () => {
    throw new TypeError("Failed to fetch");
  };
  assert.equal(await getSystemRequests(failing), null);
});

test("getSystemRequests signs out on 401 and still gives null", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => { signedOutCalls += 1; });
  try {
    assert.equal(await getSystemRequests(standIn(401, { error: "Sign in first." }).fetchFn), null);
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
});
