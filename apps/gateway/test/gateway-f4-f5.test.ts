// F4: an oversized body is refused at once without hanging the caller.
// F5: an assistant tool-call turn may have null content; other null content is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { startGateway, checkPrices } from "../src/index.ts";
import type { Gateway } from "../src/index.ts";

function fakeModel(): Promise<{ url: string; seen: { n: number }; close: () => void }> {
  const seen = { n: 0 };
  const s: Server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      seen.n++;
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      const reply = { id: "x", choices: [{ message: { role: "assistant", content: "hello" } }] };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...reply, usage }));
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => {
    const a = s.address() as { port: number };
    ok({ url: `http://127.0.0.1:${a.port}`, seen, close: () => { s.closeAllConnections(); s.close(); } });
  }));
}

const ADMIN = "test-admin-token-not-real";
const PRICES = checkPrices({ "small-model": { inPerMillion: 1_000_000, outPerMillion: 1_000_000 } });

async function setup(spec: Record<string, unknown> = {}) {
  const model = await fakeModel();
  const gw = await startGateway({
    prices: PRICES, upstream: { baseUrl: model.url }, adminToken: ADMIN, port: 0, adminPort: 0,
    maxBodyBytes: 1_000_000, log: () => {},
  });
  try {
    const r = await fetch(`${gw.adminUrl}/keys`, {
      method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ jobId: "job-test-0001", budget: 1000, models: ["small-model"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100, ...spec }),
    });
    assert.equal(r.status, 201);
    const k = (await r.json()) as { id: string; token: string };
    return { gw, model, token: k.token, done: async () => { await gw.close(); model.close(); } };
  } catch (e) {
    await gw.close();
    model.close();
    throw e;
  }
}

const ask = (gw: Gateway, token: string, body: Record<string, unknown>) =>
  fetch(`${gw.url}/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const msg = (text = "hi") => ({ model: "small-model", max_tokens: 50, messages: [{ role: "user", content: text }] });

test("F4: a 2 MB body against a 1 MB limit gets 413 at once and the server still answers", { timeout: 10_000 }, async () => {
  const s = await setup();
  try {
    const r = await ask(s.gw, s.token, msg("x".repeat(2_000_000)));
    assert.equal(r.status, 413);
    assert.equal(r.headers.get("connection"), "close");
    await r.text();
    assert.equal(s.model.seen.n, 0);

    const next = await ask(s.gw, s.token, msg());
    assert.equal(next.status, 200);
    await next.text();
    assert.equal(s.model.seen.n, 1);
  } finally {
    await s.done();
  }
});

test("F5: an assistant message with null content and tool_calls passes on a key minted with tools", { timeout: 10_000 }, async () => {
  const s = await setup({ tools: true });
  try {
    const body = {
      model: "small-model",
      max_tokens: 50,
      messages: [
        { role: "user", content: "look it up" },
        {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "call_1", type: "function", function: { name: "lookup", arguments: "{}" } }],
        },
        { role: "tool", tool_call_id: "call_1", content: "found" },
      ],
    };
    const r = await ask(s.gw, s.token, body);
    assert.equal(r.status, 200);
    await r.text();
    assert.equal(s.model.seen.n, 1);
  } finally {
    await s.done();
  }
});

test("F5: null content without tool_calls is still refused", { timeout: 10_000 }, async () => {
  const s = await setup();
  try {
    const r = await ask(s.gw, s.token, {
      model: "small-model",
      max_tokens: 50,
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: null },
      ],
    });
    assert.equal(r.status, 400);
    await r.text();
    assert.equal(s.model.seen.n, 0);
  } finally {
    await s.done();
  }
});
