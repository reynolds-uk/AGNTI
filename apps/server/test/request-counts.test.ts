// T50-09: the server counts its own requests in memory and answers
// GET /api/system/requests with the last hour's pulse and no request content.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { RequestCounts } from "../src/http/request-counts.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const SINCE = "2026-12-25T09:00:00.000Z";
const T0 = Date.parse(SINCE);
const STEP = 5 * 60_000;

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-request-counts-${label}-`));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const signInCode = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(r.status, 200);
  await r.text();
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

async function open(t: ReturnType<typeof tmp>, clock: { now: number }): Promise<Running> {
  return startServer({ dataDir: t.data, port: 0, now: () => new Date(clock.now).toISOString() });
}

test("the counter adds requests into one hour and reports errors, slowest and since", () => {
  const counts = new RequestCounts(SINCE);
  assert.deepEqual(counts.summary(T0), {
    lastHour: 0,
    errorsLastHour: 0,
    slowestMs: null,
    since: SINCE,
  });

  counts.record(T0 + 1_000, 200, 12);
  counts.record(T0 + 2_000, 201, 300);
  counts.record(T0 + 3_000, 404, 7);
  assert.deepEqual(counts.summary(T0 + 4_000), {
    lastHour: 3,
    errorsLastHour: 0,
    slowestMs: 300,
    since: SINCE,
  });
});

test("an answer of 500 or over is an error and a 404 is not", () => {
  const counts = new RequestCounts(SINCE);
  counts.record(T0 + 1_000, 500, 40);
  counts.record(T0 + 2_000, 503, 90);
  counts.record(T0 + 3_000, 404, 15);
  counts.record(T0 + 4_000, 200, 5);
  assert.deepEqual(counts.summary(T0 + 5_000), {
    lastHour: 4,
    errorsLastHour: 2,
    slowestMs: 90,
    since: SINCE,
  });
});

test("the hour rolls off one five-minute step at a time", () => {
  const counts = new RequestCounts(SINCE);
  counts.record(T0 + 1_000, 200, 5); // first step
  counts.record(T0 + STEP + 1_000, 500, 20); // second step

  const inBoth = counts.summary(T0 + 2 * STEP);
  assert.equal(inBoth.lastHour, 2);
  assert.equal(inBoth.errorsLastHour, 1);
  assert.equal(inBoth.slowestMs, 20);

  // Just before the twelfth step begins, both still fit in the twelve kept steps.
  assert.equal(counts.summary(T0 + 12 * STEP - 1).lastHour, 2);

  // At the twelfth step the first step has rolled off; the second stays.
  const afterOne = counts.summary(T0 + 12 * STEP);
  assert.equal(afterOne.lastHour, 1);
  assert.equal(afterOne.errorsLastHour, 1);
  assert.equal(afterOne.slowestMs, 20);

  // One step later the second has rolled off too.
  const afterTwo = counts.summary(T0 + 13 * STEP);
  assert.equal(afterTwo.lastHour, 0);
  assert.equal(afterTwo.errorsLastHour, 0);
  assert.equal(afterTwo.slowestMs, null);
});

test("the counter ignores bad numbers and never throws", () => {
  const counts = new RequestCounts(SINCE);
  assert.doesNotThrow(() => {
    counts.record(Number.NaN, 200, 5);
    counts.record(T0, Number.NaN, 5);
    counts.record(T0, 200, Number.POSITIVE_INFINITY);
    counts.record(T0, -1, 5);
  });
  assert.doesNotThrow(() => counts.summary(Number.NaN));
  assert.equal(counts.summary(T0).lastHour, 0);
  assert.equal(counts.summary(T0).slowestMs, null);
});

test("GET /api/system/requests needs a session and answers the last hour", async () => {
  const t = tmp("route");
  const clock = { now: T0 };
  let server: Running | null = null;
  try {
    server = await open(t, clock);
    const refused = await fetch(`${server.url}/api/system/requests`);
    await refused.text();
    assert.equal(refused.status, 401);

    const cookie = await signIn(server.url, t.data);
    const reply = await fetch(`${server.url}/api/system/requests`, { headers: { cookie } });
    assert.equal(reply.status, 200);
    assert.match(reply.headers.get("content-type") ?? "", /^application\/json/);
    assert.match(reply.headers.get("cache-control") ?? "", /no-store/);
    const body = await reply.json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ["errorsLastHour", "lastHour", "since", "slowestMs"]);
    assert.equal(body.since, SINCE);
    // The refused request and the sign-in are finished requests too.
    assert.equal(body.lastHour, 2);
    assert.equal(body.errorsLastHour, 0);
    assert.equal(typeof body.slowestMs, "number");
  } finally {
    if (server) await server.close();
    t.done();
  }
});

test("the server counts each finished request once, and a 404 is not an error", async () => {
  const t = tmp("server");
  const clock = { now: T0 };
  let server: Running | null = null;
  try {
    server = await open(t, clock);
    const cookie = await signIn(server.url, t.data);
    const before = server.requestCounts.summary(clock.now);

    const health = await fetch(`${server.url}/api/health`, { headers: { cookie } });
    await health.text();
    assert.equal(health.status, 200);

    const missing = await fetch(`${server.url}/api/no-such-address`, { headers: { cookie } });
    await missing.text();
    assert.equal(missing.status, 404);

    // Let the finished answers reach the counter before reading it.
    await new Promise<void>((done) => setImmediate(done));
    const after = server.requestCounts.summary(clock.now);
    assert.equal(after.lastHour - before.lastHour, 2);
    assert.equal(after.errorsLastHour - before.errorsLastHour, 0);
  } finally {
    if (server) await server.close();
    t.done();
  }
});

test("no query, body or header marker is kept anywhere in the counter", async () => {
  const t = tmp("marker");
  const clock = { now: T0 };
  let server: Running | null = null;
  try {
    server = await open(t, clock);
    const cookie = await signIn(server.url, t.data);
    const marker = "needleinsideananswerbody";

    const query = await fetch(`${server.url}/api/search?q=${marker}`, { headers: { cookie } });
    await query.text();
    assert.equal(query.status, 200);

    const body = await fetch(`${server.url}/api/feedback`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "screen", note: marker }),
    });
    await body.text();
    assert.equal(body.status, 201);

    const reply = await fetch(`${server.url}/api/system/requests`, { headers: { cookie } });
    const text = await reply.text();
    assert.equal(reply.status, 200);
    assert.equal(text.includes(marker), false);

    const wholeState = JSON.stringify(server.requestCounts);
    assert.equal(wholeState.includes(marker), false);
    assert.equal(wholeState.includes("needleinside"), false);
    assert.equal(wholeState.includes("/api/"), false);
  } finally {
    if (server) await server.close();
    t.done();
  }
});
