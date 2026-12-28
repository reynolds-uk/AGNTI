// The gateway refuses request fields not on its list, and holds money for the whole request as sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { startGateway, checkPrices } from "../src/index.ts";
import type { Gateway } from "../src/index.ts";

type Mode = "ok" | "no-usage" | "stream" | "stream-cut" | "fail" | "slow";

// A fake model server. It answers 10 prompt tokens and 5 completion tokens.
function fakeModel(): Promise<{ url: string; mode: { m: Mode }; seen: { n: number }; close: () => void }> {
  const mode = { m: "ok" as Mode };
  const seen = { n: 0 };
  const s: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      seen.n++;
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      const reply = { id: "x", choices: [{ message: { role: "assistant", content: "hello" } }] };
      if (mode.m === "fail") { res.writeHead(500); res.end("boom"); return; }
      if (mode.m === "slow") await new Promise((r) => setTimeout(r, 150));
      if (mode.m === "ok" || mode.m === "slow") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ...reply, usage })); return; }
      if (mode.m === "no-usage") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(reply)); return; }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "hel" } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}\n\n`);
      if (mode.m === "stream-cut") { res.destroy(); return; }
      res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, mode, seen, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

const ADMIN = "test-admin-token-not-real";
// 1 penny per token, in and out, so worst cases are easy to count.
const PRICES = checkPrices({ "small-model": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 }, "unpriced-ok": { inPerMillion: 0, outPerMillion: 0 } });

async function setup(now?: () => number) {
  const model = await fakeModel();
  const logs: Record<string, unknown>[] = [];
  const gw = await startGateway({
    prices: PRICES, upstream: { baseUrl: model.url }, adminToken: ADMIN, port: 0, adminPort: 0, now, log: (l) => logs.push(l),
  });
  const mint = async (over: Partial<Record<string, unknown>> = {}) => {
    const r = await fetch(`${gw.adminUrl}/keys`, {
      method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ jobId: "job-test-0001", budget: 1000, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100, ...over }),
    });
    assert.equal(r.status, 201);
    return (await r.json()) as { id: string; token: string };
  };
  const done = async () => { await gw.close(); model.close(); };
  return { gw, model, logs, mint, done };
}

const ask = (gw: Gateway, token: string | null, body: Record<string, unknown>) =>
  fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const msg = (text = "hi") => ({ model: "small-model", max_tokens: 50, messages: [{ role: "user", content: text }] });
const spent = async (gw: Gateway, id: string) =>
  (await (await fetch(`${gw.adminUrl}/keys/${id}`, { headers: { Authorization: `Bearer ${ADMIN}` } })).json()) as { spent: number; reserved: number; budget: number };

test("a request with n is refused and nothing is held or spent", async () => {
  const s = await setup();
  const k = await s.mint();
  const r = await ask(s.gw, k.token, { ...msg(), n: 5 });
  assert.equal(r.status, 400);
  const st = await spent(s.gw, k.id);
  assert.equal(st.reserved, 0);
  assert.equal(st.spent, 0);
  assert.equal(s.model.seen.n, 0);
  await s.done();
});

test("a request with response_format is refused", async () => {
  const s = await setup();
  const k = await s.mint();
  const r = await ask(s.gw, k.token, { ...msg(), response_format: { type: "json_object" } });
  assert.equal(r.status, 400);
  assert.equal(s.model.seen.n, 0);
  await s.done();
});

test("on a key minted with tools, a large tools list is counted in the hold, so a key just below its cost is refused", async () => {
  const s = await setup();
  // 1p a token: 20,000 input tokens cost 20,000p, so 19,999p is just below.
  const k = await s.mint({ budget: 19_999, tools: true });
  const tools = [{ type: "function", function: { name: "t", description: "x".repeat(20_000), parameters: {} } }];
  const r = await ask(s.gw, k.token, { ...msg(), tools });
  assert.equal(r.status, 402);
  assert.equal(s.model.seen.n, 0);
  assert.equal((await spent(s.gw, k.id)).spent, 0);
  await s.done();
});

test("an ordinary request still passes", async () => {
  const s = await setup();
  const k = await s.mint();
  const r = await ask(s.gw, k.token, msg());
  assert.equal(r.status, 200);
  assert.equal(s.model.seen.n, 1);
  await s.done();
});
