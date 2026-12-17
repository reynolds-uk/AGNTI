// T15-08: the helper's key view shows how many times a key overshot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { startGateway, checkPrices } from "../src/index.ts";
import type { Gateway } from "../src/index.ts";

type Mode = "ok" | "overshoot";

// A fake model server. In "overshoot" mode it reports far more usage than the hold.
function fakeModel(): Promise<{ url: string; mode: { m: Mode }; close: () => void }> {
  const mode = { m: "ok" as Mode };
  const s: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const usage = mode.m === "overshoot"
        ? { prompt_tokens: 10, completion_tokens: 1000, total_tokens: 1010 }
        : { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      const reply = { id: "x", choices: [{ message: { role: "assistant", content: "hello" } }] };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...reply, usage }));
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, mode, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

const admin = "test-admin-token-not-real";
// 1 penny per token, in and out, so worst cases are easy to count.
const PRICES = checkPrices({ "small-model": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 } });

async function setup() {
  const model = await fakeModel();
  const gw = await startGateway({
    prices: PRICES, upstream: { baseUrl: model.url }, adminToken: admin, port: 0, adminPort: 0, log: () => {},
  });
  const mint = async (over: Partial<Record<string, unknown>> = {}) => {
    const r = await fetch(`${gw.adminUrl}/keys`, {
      method: "POST", headers: { Authorization: `Bearer ${admin}` },
      body: JSON.stringify({ jobId: "job-test-0001", budget: 1000, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100, ...over }),
    });
    assert.equal(r.status, 201);
    return (await r.json()) as { id: string; token: string };
  };
  const view = async (id: string) =>
    (await (await fetch(`${gw.adminUrl}/keys/${id}`, { headers: { Authorization: `Bearer ${admin}` } })).json()) as {
      overshoots: number;
      closed: boolean;
    };
  const done = async () => { await gw.close(); model.close(); };
  return { gw, model, mint, view, done };
}

const ask = (gw: Gateway, token: string, body: Record<string, unknown>) =>
  fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const msg = () => ({ model: "small-model", max_tokens: 50, messages: [{ role: "user", content: "hi" }] });

test("the key view starts at zero overshoots", async () => {
  const s = await setup();
  const k = await s.mint();
  const before = await s.view(k.id);
  assert.equal(before.overshoots, 0);
  assert.equal(before.closed, false);
  await s.done();
});

test("a reply whose usage is larger than the hold shows one overshoot and a closed key", async () => {
  const s = await setup();
  const k = await s.mint();
  s.model.mode.m = "overshoot";
  const r = await ask(s.gw, k.token, msg());
  assert.equal(r.status, 200);
  await r.text();
  const after = await s.view(k.id);
  assert.equal(after.overshoots, 1);
  assert.equal(after.closed, true);
  await s.done();
});
