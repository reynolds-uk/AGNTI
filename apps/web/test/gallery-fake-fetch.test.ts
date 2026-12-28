import test from "node:test";
import assert from "node:assert/strict";
import { fetchFromGallery, installFakeFetch, replyFor } from "../src/gallery/fake-fetch.ts";
import type { Reply } from "../src/gallery/fake-fetch.ts";

function reply(status: number, body: unknown): Reply {
  return { status, body };
}

test("the matching reply key returns its status and body", () => {
  const replies = {
    "GET /api/brief": reply(200, { headline: "One thing needs you." }),
    "GET /api/today": reply(200, { approvals: [] }),
  };
  assert.deepEqual(replyFor(replies, "GET", "/api/brief"), replies["GET /api/brief"]);
});

test("the longest matching key wins over a shorter prefix", () => {
  const replies = {
    "GET /api": reply(200, { from: "root" }),
    "GET /api/brief": reply(200, { from: "brief" }),
    "GET /api/brief/more": reply(200, { from: "more" }),
  };
  assert.deepEqual(replyFor(replies, "GET", "/api/brief/more?x=1"), { status: 200, body: { from: "more" } });
  assert.deepEqual(replyFor(replies, "GET", "/api/brief"), { status: 200, body: { from: "brief" } });
  assert.deepEqual(replyFor(replies, "GET", "/api/today"), { status: 200, body: { from: "root" } });
});

test("no matching key answers 404 with a plain JSON body", () => {
  const answer = replyFor({ "GET /api/brief": reply(200, {}) }, "GET", "/api/missing");
  assert.equal("status" in answer, true);
  if (!("status" in answer)) throw new Error("expected a reply");
  assert.equal(answer.status, 404);
  assert.deepEqual(answer.body, { error: "Not found" });
});

test("the method must match the key", () => {
  const replies = {
    "GET /api/brief": reply(200, { from: "get" }),
    "POST /api/brief": reply(201, { from: "post" }),
  };
  assert.deepEqual(replyFor(replies, "POST", "/api/brief"), { status: 201, body: { from: "post" } });
  assert.deepEqual(replyFor(replies, "PUT", "/api/brief"), { status: 404, body: { error: "Not found" } });
});

test("the method is read without regard to case", () => {
  const replies = { "POST /api/chat": reply(200, { ok: true }) };
  assert.deepEqual(replyFor(replies, "post", "/api/chat"), { status: 200, body: { ok: true } });
  assert.deepEqual(replyFor(replies, "  Post ", "/api/chat"), { status: 200, body: { ok: true } });
});

test("a query string does not stop a path prefix matching", () => {
  const replies = { "GET /api/today": reply(200, { ok: true }) };
  assert.deepEqual(replyFor(replies, "GET", "/api/today?filter=needs-you"), {
    status: 200,
    body: { ok: true },
  });
});

test("a path prefix only matches on a path boundary", () => {
  const replies = { "GET /api/today": reply(200, { ok: true }) };
  assert.equal(replyFor(replies, "GET", "/api/todayish").status, 404);
  assert.equal(replyFor(replies, "GET", "/api/today/more").status, 200);
});

test("a prefix ending in a slash matches everything below it", () => {
  const replies = { "GET /api/projects/": reply(200, { list: true }) };
  assert.deepEqual(replyFor(replies, "GET", "/api/projects/1/items"), {
    status: 200,
    body: { list: true },
  });
  assert.equal(replyFor(replies, "GET", "/api/projects").status, 404);
});

test("a full address matches the same way as a path", () => {
  const replies = { "GET /api/brief": reply(200, { headline: "Hello." }) };
  assert.deepEqual(replyFor(replies, "GET", "https://example.test/api/brief?x=1"), {
    status: 200,
    body: { headline: "Hello." },
  });
});

test("replyFor leaves the replies object unchanged", () => {
  const replies = { "GET /api/brief": reply(200, { headline: "Hello." }) };
  const before = structuredClone(replies);
  const answer = replyFor(replies, "GET", "/api/brief");
  assert.equal(answer, replies["GET /api/brief"]);
  assert.deepEqual(replies, before);
});

test("a fail reply rejects like a failed network call", async () => {
  const replies = { "GET /api/brief": { fail: true as const } };
  await assert.rejects(fetchFromGallery(replies, "/api/brief"), (error: unknown) => {
    assert.equal(error instanceof TypeError, true);
    assert.equal((error as Error).message, "Failed to fetch");
    return true;
  });
});

test("a wait reply returns a promise that never settles", async () => {
  const pending = fetchFromGallery({ "GET /api/brief": { wait: true } }, "/api/brief");
  const result = await Promise.race([
    pending.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
  assert.equal(result, "pending");
});

test("a successful reply resolves with a JSON response", async () => {
  const replies = {
    "GET /api/brief": reply(200, { headline: "Two things wait.", sections: [] }),
  };
  const response = await fetchFromGallery(replies, "/api/brief");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.deepEqual(await response.json(), { headline: "Two things wait.", sections: [] });
});

test("an HTTP error status resolves with its reason instead of rejecting", async () => {
  const replies = {
    "GET /api/brief": reply(500, { error: "The brief could not be loaded." }),
  };
  const response = await fetchFromGallery(replies, "/api/brief");
  assert.equal(response.status, 500);
  assert.equal(response.ok, false);
  assert.deepEqual(await response.json(), { error: "The brief could not be loaded." });
});

test("a request's method and address are taken from a Request object", async () => {
  const replies = {
    "POST /api/search": reply(200, { hits: ["one"] }),
    "GET /api/search": reply(200, { hits: [] }),
  };
  const request = new Request("https://example.test/api/search?q=one", { method: "POST" });
  const response = await fetchFromGallery(replies, request);
  assert.deepEqual(await response.json(), { hits: ["one"] });
});

test("an absolute URL and a URL object are both read as the request address", async () => {
  const replies = { "GET /api/brief": reply(200, { ok: true }) };
  const fromString = await fetchFromGallery(replies, "https://example.test/api/brief");
  const fromUrl = await fetchFromGallery(replies, new URL("https://example.test/api/brief?x=1"));
  assert.deepEqual(await fromString.json(), { ok: true });
  assert.deepEqual(await fromUrl.json(), { ok: true });
});

test("installing replaces fetch and restoring puts the real one back", async () => {
  const original = (async () => new Response("real")) as typeof fetch;
  const target = { fetch: original };
  const restore = installFakeFetch(
    { "GET /api/brief": reply(200, { headline: "Made up." }) },
    target,
  );
  assert.notEqual(target.fetch, original);
  const response = await target.fetch("/api/brief", { method: "GET" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { headline: "Made up." });
  restore();
  assert.equal(target.fetch, original);
  const real = await target.fetch("/api/brief");
  assert.equal(await real.text(), "real");
});

test("an installed fake fetch gives the 404 when nothing matches and rejects a fail state", async () => {
  const original = (async () => new Response("real")) as typeof fetch;
  const target = { fetch: original };
  const restore = installFakeFetch(
    { "GET /api/offline": { fail: true as const } },
    target,
  );
  const missing = await target.fetch("/api/brief");
  assert.equal(missing.status, 404);
  await assert.rejects(target.fetch("/api/offline"), TypeError);
  restore();
  assert.equal(target.fetch, original);
});
