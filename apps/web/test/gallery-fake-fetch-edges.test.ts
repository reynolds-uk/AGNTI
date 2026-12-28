import test from "node:test";
import assert from "node:assert/strict";
import { fetchFromGallery, installFakeFetch, replyFor } from "../src/gallery/fake-fetch.ts";
import type { Reply } from "../src/gallery/fake-fetch.ts";

const BAD_TEXT = "The gallery reply could not be read.";

function reply(status: number, body: unknown): Reply {
  return { status, body };
}

async function jsonOf(promise: Promise<Response>): Promise<{ status: number; body: unknown }> {
  const response = await promise;
  return { status: response.status, body: await response.json() };
}

function badReplies(body: unknown): Record<string, Reply> {
  return { "GET /api/bad": body as Reply };
}

test("empty replies, empty method and empty address answer 404 without throwing", async () => {
  const notFound = { status: 404, body: { error: "Not found" } };
  assert.deepEqual(replyFor({}, "GET", ""), notFound);
  assert.deepEqual(replyFor({}, "", "/api/brief"), notFound);
  assert.deepEqual(await jsonOf(fetchFromGallery({}, "")), notFound);
  assert.deepEqual(await jsonOf(fetchFromGallery({}, null as unknown as RequestInfo)), notFound);
});

// Fault: a reply status past the allowed range threw a raw RangeError out of new Response instead of a plain answer.
test("the largest allowed status 599 answers and one past it 600 is a plain error", async () => {
  const replies = {
    "GET /api/edge": reply(599, { edge: true }),
    "GET /api/past": reply(600, { edge: false }),
  };
  const edge = await fetchFromGallery(replies, "/api/edge");
  assert.equal(edge.status, 599);
  assert.deepEqual(await edge.json(), { edge: true });

  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/past")), {
    status: 500,
    body: { error: BAD_TEXT },
  });
  assert.deepEqual(replyFor(replies, "GET", "/api/past"), {
    status: 500,
    body: { error: BAD_TEXT },
  });
});

// Fault: a null, wrongly shaped or badly typed reply crashed with a raw TypeError or produced a misleading 200.
test("wrong reply types, wrong shapes and missing fields are plain errors", async () => {
  const bad: unknown[] = [
    null,
    undefined,
    42,
    "text",
    true,
    [],
    {},
    { body: { ok: true } },
    { status: "200", body: { ok: true } },
    { status: 200.5, body: { ok: true } },
    { status: NaN, body: { ok: true } },
    { status: 199, body: { ok: true } },
    { fail: "yes" },
    { wait: 1 },
    { status: 200, get body(): unknown { throw new Error("no body"); } },
  ];
  for (const value of bad) {
    assert.deepEqual(await jsonOf(fetchFromGallery(badReplies(value), "/api/bad")), {
      status: 500,
      body: { error: BAD_TEXT },
    });
  }

  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  assert.deepEqual(await jsonOf(fetchFromGallery(badReplies(revoked.proxy), "/api/bad")), {
    status: 500,
    body: { error: BAD_TEXT },
  });
});

// Fault: a body that JSON.stringify could not encode threw out of the fake fetch instead of answering with a plain error.
test("a body that cannot be turned into JSON is a plain error", async () => {
  const circular: { self?: unknown } = {};
  circular.self = circular;
  const badBodies: unknown[] = [
    circular,
    { big: 1n },
    { toJSON() { throw new Error("no json"); } },
  ];
  for (const body of badBodies) {
    assert.deepEqual(await jsonOf(fetchFromGallery({ "GET /api/bad": reply(200, body) }, "/api/bad")), {
      status: 500,
      body: { error: BAD_TEXT },
    });
  }
});

test("text with quotes, emoji and non-English letters is kept in the reply body", async () => {
  const text = 'He said "café" — 日本語 🙂 Привет \'bye\'';
  const replies = { "GET /api/text": reply(200, { text, nested: [text] }) };
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/text")), {
    status: 200,
    body: { text, nested: [text] },
  });

  const query = encodeURIComponent("café 🙂");
  const queryReplies = { [`GET /api/search?q=${query}`]: reply(200, { echo: "café 🙂" }) };
  assert.deepEqual(await jsonOf(fetchFromGallery(queryReplies, `/api/search?q=${query}`)), {
    status: 200,
    body: { echo: "café 🙂" },
  });
});

test("names such as toString and __proto__ used as keys stay plain text", async () => {
  const body: unknown = JSON.parse(
    '{"__proto__":{"polluted":true},"toString":"plain","constructor":"also plain"}',
  );
  const replies = Object.create(null) as Record<string, Reply>;
  replies["GET /api/toString"] = reply(200, { name: "toString" });
  replies["GET /api/__proto__"] = reply(200, body);
  replies["GET /api/constructor"] = reply(200, { name: "constructor" });
  replies["toString /api/method"] = reply(200, { method: "toString" });
  replies["toString"] = reply(200, { ignored: true });
  replies["__proto__"] = reply(200, { ignored: true });

  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/toString")), {
    status: 200,
    body: { name: "toString" },
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/constructor")), {
    status: 200,
    body: { name: "constructor" },
  });
  assert.deepEqual(
    await jsonOf(fetchFromGallery(replies, "/api/method", { method: "toString" })),
    { status: 200, body: { method: "toString" } },
  );
  const protoAnswer = await jsonOf(fetchFromGallery(replies, "/api/__proto__"));
  assert.equal(protoAnswer.status, 200);
  assert.deepEqual(protoAnswer.body, body);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.deepEqual(replyFor(replies, "get", "/api/not-there"), {
    status: 404,
    body: { error: "Not found" },
  });
});

test("repeated calls give the same answer and leave replies unchanged", async () => {
  const replies = {
    "GET /api/brief": reply(200, { headline: "Same." }),
    "GET /api/wait": { wait: true as const },
    "GET /api/fail": { fail: true as const },
  };
  const before = structuredClone(replies);
  for (let index = 0; index < 2; index += 1) {
    assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/brief")), {
      status: 200,
      body: { headline: "Same." },
    });
    assert.deepEqual(replyFor(replies, "GET", "/api/brief"), replies["GET /api/brief"]);
  }
  assert.deepEqual(replies, before);
});

test("two keys where one is a prefix of the other pick the longest matching key", () => {
  const replies = {
    "GET /api/brief": reply(200, { from: "brief" }),
    "GET /api/brief/more": reply(200, { from: "more" }),
    "GET /api/briefing": reply(200, { from: "briefing" }),
  };
  assert.deepEqual(replyFor(replies, "GET", "/api/brief"), replies["GET /api/brief"]);
  assert.deepEqual(replyFor(replies, "GET", "/api/brief/more"), replies["GET /api/brief/more"]);
  assert.deepEqual(replyFor(replies, "GET", "/api/briefing"), replies["GET /api/briefing"]);
  assert.equal(replyFor(replies, "GET", "/api/briefings").status, 404);
});

// Fault: a key with a query matched any longer query value because it only checked a plain string prefix.
test("a key with a query matches its own query and extra parameters but not a longer value", async () => {
  const replies = { "GET /api/jobs?filter=running": reply(200, { from: "running" }) };
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/jobs?filter=running")), {
    status: 200,
    body: { from: "running" },
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/jobs?filter=running&page=2")), {
    status: 200,
    body: { from: "running" },
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/jobs?filter=runningmore")), {
    status: 404,
    body: { error: "Not found" },
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/jobs?filter=finished")), {
    status: 404,
    body: { error: "Not found" },
  });
  assert.deepEqual(
    await jsonOf(fetchFromGallery(replies, "https://example.test/api/jobs?filter=running")),
    { status: 200, body: { from: "running" } },
  );

  const both = {
    "GET /api/jobs": reply(200, { from: "all" }),
    "GET /api/jobs?filter=running": reply(200, { from: "running" }),
  };
  assert.deepEqual(replyFor(both, "GET", "/api/jobs?filter=running"), both["GET /api/jobs?filter=running"]);
});

test("a call with a full address and a call with a path only get the same reply", async () => {
  const replies = { "GET /api/brief": reply(200, { ok: true }) };
  const full = await jsonOf(fetchFromGallery(replies, "https://example.test/api/brief?x=1#part"));
  const path = await jsonOf(fetchFromGallery(replies, "/api/brief?x=1"));
  const url = await jsonOf(fetchFromGallery(replies, new URL("https://example.test/api/brief")));
  assert.deepEqual(full, { status: 200, body: { ok: true } });
  assert.deepEqual(path, full);
  assert.deepEqual(url, full);
});

test("a method in lower case or with spaces matches an upper-case key", async () => {
  const replies = { "POST /api/chat": reply(201, { sent: true }) };
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/chat", { method: "post" })), {
    status: 201,
    body: { sent: true },
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/chat", { method: "  Post  " })), {
    status: 201,
    body: { sent: true },
  });
  assert.deepEqual(replyFor(replies, "post", "/api/chat"), replies["POST /api/chat"]);
  const request = new Request("https://example.test/api/chat", { method: "POST" });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, request)), {
    status: 201,
    body: { sent: true },
  });
});

test("a body that is text, a list or null is answered as JSON", async () => {
  const replies = {
    "GET /api/text": reply(200, "plain text"),
    "GET /api/list": reply(200, ["one", 2, null]),
    "GET /api/null": reply(200, null),
  };
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/text")), {
    status: 200,
    body: "plain text",
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/list")), {
    status: 200,
    body: ["one", 2, null],
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/null")), {
    status: 200,
    body: null,
  });
});

test("a reply with no body answers 200 with a null JSON body", async () => {
  const replies = { "GET /api/empty": { status: 200 } as Reply };
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "/api/empty")), {
    status: 200,
    body: null,
  });
});

// Fault: a 204 reply with an unencodable made-up body threw instead of simply having no body.
test("a reply with status 204 has no body even when a body was written", async () => {
  const circular: { self?: unknown } = {};
  circular.self = circular;
  const replies = {
    "GET /api/gone": reply(204, { ignored: true }),
    "GET /api/gone-circle": reply(204, circular),
  };
  const gone = await fetchFromGallery(replies, "/api/gone");
  assert.equal(gone.status, 204);
  assert.equal(gone.body, null);
  assert.equal(await gone.text(), "");

  const circle = await fetchFromGallery(replies, "/api/gone-circle");
  assert.equal(circle.status, 204);
  assert.equal(circle.body, null);
});

// Fault: restoring an older fake fetch first left an old fake or the wrong fetch installed instead of the real one.
test("installing twice and putting back twice leaves the real fetch in place", async () => {
  const original = (async () => new Response("real")) as typeof fetch;
  const target = { fetch: original };
  const restoreFirst = installFakeFetch({ "GET /api/one": reply(200, { n: 1 }) }, target);
  assert.deepEqual(await jsonOf(target.fetch("/api/one")), { status: 200, body: { n: 1 } });

  const restoreSecond = installFakeFetch({ "GET /api/two": reply(200, { n: 2 }) }, target);
  assert.deepEqual(await jsonOf(target.fetch("/api/two")), { status: 200, body: { n: 2 } });

  restoreFirst();
  assert.deepEqual(await jsonOf(target.fetch("/api/two")), { status: 200, body: { n: 2 } });
  assert.equal((await target.fetch("/api/one")).status, 404);

  restoreSecond();
  assert.equal(target.fetch, original);
  restoreSecond();
  restoreFirst();
  assert.equal(target.fetch, original);
});

test("a call made after the real fetch was put back goes to the real one", async () => {
  let realCalls = 0;
  const original = (async () => {
    realCalls += 1;
    return new Response("real", { status: 201 });
  }) as typeof fetch;
  const target = { fetch: original };
  const restore = installFakeFetch({ "GET /api/fake": reply(200, { fake: true }) }, target);
  assert.deepEqual(await jsonOf(target.fetch("/api/fake")), { status: 200, body: { fake: true } });
  assert.equal(realCalls, 0);

  restore();
  assert.equal(target.fetch, original);
  const real = await target.fetch("/api/fake");
  assert.equal(real.status, 201);
  assert.equal(await real.text(), "real");
  assert.equal(realCalls, 1);
});

test("a fail reply rejects with a plain TypeError every time", async () => {
  const replies = { "GET /api/offline": { fail: true as const } };
  assert.deepEqual(replyFor(replies, "GET", "/api/offline"), { fail: true });
  for (let index = 0; index < 2; index += 1) {
    await assert.rejects(fetchFromGallery(replies, "/api/offline"), (error: unknown) => {
      assert.equal(error instanceof TypeError, true);
      assert.equal((error as Error).message, "Failed to fetch");
      return true;
    });
  }
});

test("a wait reply stays pending without settling", async () => {
  const replies = { "GET /api/wait": { wait: true as const } };
  assert.deepEqual(replyFor(replies, "GET", "/api/wait"), { wait: true });
  const pending = fetchFromGallery(replies, "/api/wait");
  const result = await Promise.race([
    pending.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
  assert.equal(result, "pending");
});

test("an address the URL parser rejects still answers through the plain fallback", async () => {
  const replies = { "GET /http://[": reply(200, { fallback: true }) };
  assert.deepEqual(replyFor(replies, "GET", "http://["), replies["GET /http://["]);
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, "http://[")), {
    status: 200,
    body: { fallback: true },
  });
});

// Fault: a request or init with a throwing getter or a wrong type threw out of the fake fetch instead of answering plainly.
test("request and reply lookup inputs of the wrong type fall back without throwing", async () => {
  const replies = { "GET /api/ok": reply(200, { ok: true }) };
  const notFound = { status: 404, body: { error: "Not found" } };

  assert.deepEqual(replyFor(null as unknown as Record<string, Reply>, "GET", "/api/ok"), notFound);
  assert.deepEqual(replyFor(replies, null as unknown as string, "/api/ok"), notFound);
  assert.deepEqual(replyFor(replies, "GET", null as unknown as string), notFound);

  const hostileInput = {
    get url(): string { throw new Error("no url"); },
    get method(): string { throw new Error("no method"); },
  };
  const hostileInit = {
    get method(): string { throw new Error("no method"); },
  };
  const pending = fetchFromGallery(
    replies,
    hostileInput as unknown as RequestInfo,
    hostileInit as unknown as RequestInit,
  );
  assert.equal(typeof pending.then, "function");
  assert.deepEqual(await jsonOf(pending), notFound);

  const hostileUrl = Object.create(null) as { url?: unknown };
  Object.defineProperty(hostileUrl, "url", {
    get() { throw new Error("no url"); },
  });
  assert.deepEqual(await jsonOf(fetchFromGallery(replies, hostileUrl as unknown as RequestInfo)), notFound);
});

// Fault: inherited fail and wait names on a reply were read through the prototype and changed a plain reply.
test("inherited fail and wait names on a reply do not act as its fields", async () => {
  const inherited = Object.create({ fail: true, wait: true }) as Record<string, unknown>;
  inherited.status = 200;
  inherited.body = { ok: true };
  assert.deepEqual(
    await jsonOf(fetchFromGallery({ "GET /api/plain": inherited as unknown as Reply }, "/api/plain")),
    { status: 200, body: { ok: true } },
  );
});
