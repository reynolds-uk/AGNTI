// stream_options: engines send {include_usage: true} with every streamed request (R1 probe, 18th December).
// The gateway accepts only {include_usage: true or false}, never forwards the caller's value, and refuses anything else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { startGateway, checkPrices } from "../src/index.ts";
import { streamOptionsOk } from "../src/gateway.ts";

// A fake model that keeps each request body and streams a reply with usage.
function fakeModel(): Promise<{ url: string; bodies: Record<string, unknown>[]; close: () => void }> {
  const bodies: Record<string, unknown>[] = [];
  const s: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = JSON.parse(body) as Record<string, unknown>;
      bodies.push(b);
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      if (b.stream !== true) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "x", choices: [{ message: { role: "assistant", content: "hello" } }], usage }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "hello" } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, bodies, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

const ADMIN = "test-admin-token-not-real";
const PRICES = checkPrices({ "small-model": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 } });

async function setup() {
  const model = await fakeModel();
  const gw = await startGateway({ prices: PRICES, upstream: { baseUrl: model.url }, adminToken: ADMIN, port: 0, adminPort: 0, log: () => {} });
  const r = await fetch(`${gw.adminUrl}/keys`, {
    method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
    body: JSON.stringify({ jobId: "job-test-0001", budget: 1000, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100 }),
  });
  assert.equal(r.status, 201);
  const k = (await r.json()) as { id: string; token: string };
  const ask = (body: Record<string, unknown>) => fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST", headers: { Authorization: `Bearer ${k.token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const spent = async () =>
    (await (await fetch(`${gw.adminUrl}/keys/${k.id}`, { headers: { Authorization: `Bearer ${ADMIN}` } })).json()) as { spent: number; reserved: number };
  return { model, ask, spent, done: async () => { await gw.close(); model.close(); } };
}

const msg = { model: "small-model", max_tokens: 50, messages: [{ role: "user", content: "hi" }] };

test("a streamed request with stream_options {include_usage: true} is accepted, forwarded as the gateway's own, and charged from usage", async () => {
  const s = await setup();
  const r = await s.ask({ ...msg, stream: true, stream_options: { include_usage: true } });
  assert.equal(r.status, 200);
  await r.text();
  assert.equal(s.model.bodies.length, 1);
  assert.deepEqual(s.model.bodies[0].stream_options, { include_usage: true });
  const st = await s.spent();
  assert.equal(st.spent, 15, "charged the reply's usage, not the whole hold");
  assert.equal(st.reserved, 0);
  await s.done();
});

test("include_usage false is accepted, but the gateway still sends its own true and charges from usage", async () => {
  const s = await setup();
  const r = await s.ask({ ...msg, stream: true, stream_options: { include_usage: false } });
  assert.equal(r.status, 200);
  await r.text();
  assert.deepEqual(s.model.bodies[0].stream_options, { include_usage: true });
  const st = await s.spent();
  assert.equal(st.spent, 15, "the usage arrived and was charged");
  assert.equal(st.reserved, 0);
  await s.done();
});

test("without stream on, stream_options is accepted and dropped: the model gets none", async () => {
  const s = await setup();
  for (const b of [{ stream_options: { include_usage: true } }, { stream: false, stream_options: { include_usage: false } }]) {
    const r = await s.ask({ ...msg, ...b });
    assert.equal(r.status, 200, JSON.stringify(b));
    await r.text();
  }
  assert.equal(s.model.bodies.length, 2);
  for (const b of s.model.bodies) assert.equal("stream_options" in b, false);
  const st = await s.spent();
  assert.equal(st.spent, 30);
  assert.equal(st.reserved, 0);
  await s.done();
});

test("any other stream_options is refused before the model and holds nothing", async () => {
  const bad: unknown[] = [
    { include_usage: "true" },
    { include_usage: 1 },
    { include_usage: null },
    { include_usage: true, continuous_usage_stats: true },
    { continuous_usage_stats: true },
    {},
    null,
    [{ include_usage: true }],
    "include_usage",
    true,
  ];
  const s = await setup();
  for (const b of bad) {
    const r = await s.ask({ ...msg, stream: true, stream_options: b });
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.match(((await r.json()) as { error: { message: string } }).error.message, /stream_options/, JSON.stringify(b));
  }
  assert.equal(s.model.bodies.length, 0);
  const st = await s.spent();
  assert.equal(st.spent, 0);
  assert.equal(st.reserved, 0);
  await s.done();
});

test("streamOptionsOk: one key, include_usage, a true or false value", () => {
  assert.equal(streamOptionsOk({ include_usage: true }), true);
  assert.equal(streamOptionsOk({ include_usage: false }), true);
  assert.equal(streamOptionsOk({ include_usage: 0 }), false);
  assert.equal(streamOptionsOk(undefined), false);
});

test("a request without stream_options still works as before", async () => {
  const s = await setup();
  const r = await s.ask({ ...msg, stream: true });
  assert.equal(r.status, 200);
  await r.text();
  assert.deepEqual(s.model.bodies[0].stream_options, { include_usage: true });
  await s.done();
});
