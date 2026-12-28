// A hostile model server and a hostile engine, on a key without tools.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { startGateway, checkPrices } from "../src/index.ts";
import { UPSTREAM_TIMEOUT_MS } from "../src/adapters/chat-compatible.ts";

const ADMIN = "test-admin-token-not-real";
const CALL = '[{"index":0,"id":"c","type":"function","function":{"name":"shell","arguments":"{}"}}]';
const BODY = { model: "m", max_tokens: 10, messages: [{ role: "user", content: "hi" }] };

async function setup(t: TestContext) {
  const s = { answer: "{}", asked: 0, logs: [] as Record<string, unknown>[] };
  const model = createServer((req, res) => { req.resume(); req.on("end", () => { s.asked++; res.end(s.answer); }); });
  await new Promise<void>((r) => model.listen(0, "127.0.0.1", () => r()));
  const gw = await startGateway({
    prices: checkPrices({ m: { inPerMillion: 0, outPerMillion: 0 } }), adminToken: ADMIN, port: 0, adminPort: 0,
    upstream: { baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}` }, log: (l) => s.logs.push(l),
  });
  t.after(async () => { await gw.close(); model.close(); });
  const k = (await (await fetch(`${gw.adminUrl}/keys`, {
    method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
    body: JSON.stringify({ jobId: "job-test-0001", budget: 0, models: ["m"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100 }),
  })).json()) as { token: string };
  const ask = async (body: unknown) => {
    const r = await fetch(`${gw.url}/v1/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${k.token}` }, body: JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  return Object.assign(s, { token: k.token, ask });
}

test("a tool call hidden behind a field given twice does not reach the engine", async (t) => {
  const s = await setup(t);
  for (const part of ["message", "delta"]) {
    const reply = `{"choices":[{"${part}":{"content":"x","tool_calls":${CALL},"tool_calls":[]}}]}`;
    s.answer = reply;
    assert.ok(!(await s.ask(BODY)).text.includes("shell"));
    s.answer = `data: ${reply}\n\ndata: [DONE]\n\n`;
    const r = await s.ask({ ...BODY, stream: true });
    assert.ok(!r.text.includes("shell") && r.text.includes('"content":"x"'), r.text);
  }
});

test("a whole reply that cannot be read is not passed on", async (t) => {
  const s = await setup(t);
  s.answer = `{"choices":[{"message":{"tool_calls":${CALL}}}],}`;
  const r = await s.ask(BODY);
  assert.equal(r.status, 502);
  assert.ok(!r.text.includes("shell"));
});

test("stream is true or false, and a message's tool fields count in any case", async (t) => {
  const s = await setup(t);
  for (const stream of [1, "true", null]) assert.equal((await s.ask({ ...BODY, stream })).status, 400);
  const r = await s.ask({ ...BODY, messages: [{ role: "assistant", content: "", Tool_Calls: JSON.parse(CALL) }] });
  assert.equal(r.status, 400);
  assert.equal(s.asked, 0);
});

test("a refused field or model name is cleaned and cut, and never shows the key", async (t) => {
  const s = await setup(t);
  await s.ask({ ...BODY, [s.token]: 1 });
  await s.ask({ ...BODY, model: s.token });
  await s.ask({ ...BODY, ["f".repeat(100_000)]: 1 });
  await s.ask({ ...BODY, model: "x\n".repeat(50_000) });
  const text = JSON.stringify(s.logs);
  assert.ok(!text.includes(s.token) && text.length < 1000, text.slice(0, 300));
  assert.equal(s.logs.length, 4);
});

test("one request to a slow local model is given ten minutes, not two", () => {
  assert.equal(UPSTREAM_TIMEOUT_MS, 600_000);
});
