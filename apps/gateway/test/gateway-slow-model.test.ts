// A slow local model is waited for as long as the gateway says, not as long as Node's own fetch allows (300 s).
// The fetch limit is made short here, so the test shows in seconds what the real one does in five minutes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { startGateway, checkPrices } from "../src/index.ts";

const ADMIN = "test-admin-token-not-real";
// Where Node keeps what fetch sends with. Node 26 keeps it under the second name and leaves a wrapper under the first,
// which cannot be made from limits; earlier versions have the first name only.
const PLACES = [Symbol.for("undici.globalDispatcher.2"), Symbol.for("undici.globalDispatcher.1")];
const END = 'data: {"choices":[{"delta":{"content":" and the rest"}}],"usage":{"prompt_tokens":1,"completion_tokens":1}}\n\ndata: [DONE]\n\n';
const WHOLE = '{"choices":[{"message":{"content":"whole"}}],"usage":{"prompt_tokens":1,"completion_tokens":1}}';
const WAIT = 3000;

test("a model that is silent for longer than fetch's own limit is still waited for, whole or streamed", { timeout: 25_000 }, async (t) => {
  const model = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => { text += c; });
    req.on("end", () => {
      const asked = JSON.parse(text) as { stream?: boolean; messages: { content: string }[] };
      if (asked.messages[0].content === "pause") res.write('data: {"choices":[{"delta":{"content":"half"}}]}\n\n');
      setTimeout(() => res.end(asked.stream ? END : WHOLE), WAIT);
    });
  });
  await new Promise<void>((r) => model.listen(0, "127.0.0.1", () => r()));
  const logs: Record<string, unknown>[] = [];
  const gw = await startGateway({
    prices: checkPrices({ m: { inPerMillion: 0, outPerMillion: 0 } }), adminToken: ADMIN, port: 0, adminPort: 0,
    upstream: { baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}` }, log: (l) => logs.push(l),
  });
  t.after(async () => { await gw.close(); model.closeAllConnections(); model.close(); });
  const key = (await (await fetch(`${gw.adminUrl}/keys`, {
    method: "POST", headers: { Authorization: `Bearer ${ADMIN}` },
    body: JSON.stringify({ jobId: "job-test-0001", budget: 0, models: ["m"], expiresAt: "2099-01-01T00:00:00Z", maxTokensPerRequest: 100 }),
  })).json()) as { token: string };

  const g = globalThis as unknown as Record<symbol, { constructor: new (o: object) => object }>;
  const place = PLACES.find((p) => g[p]);
  if (place) {
    const usual = g[place];
    g[place] = new usual.constructor({ headersTimeout: 1000, bodyTimeout: 1000 }) as typeof usual;
    t.after(() => { g[place] = usual; });
  }
  const ask = (content: string, stream: boolean) => new Promise<{ status: number; text: string }>((ok, fail) => {
    const req = request(`${gw.url}/v1/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${key.token}` } }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => ok({ status: res.statusCode ?? 0, text }));
    });
    req.on("error", fail);
    req.end(JSON.stringify({ model: "m", max_tokens: 10, stream, messages: [{ role: "user", content }] }));
  });
  const [streamed, whole, paused] = await Promise.all([ask("silent", true), ask("silent", false), ask("pause", true)]);
  assert.deepEqual([streamed.status, whole.status, paused.status], [200, 200, 200], JSON.stringify(logs));
  assert.ok(whole.text.includes("whole"));
  assert.ok(paused.text.includes("half") && paused.text.includes("and the rest") && paused.text.includes("[DONE]"));
  assert.deepEqual(logs.map((l) => l.result), ["ok", "ok", "ok"]);
});
